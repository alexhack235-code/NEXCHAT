import crypto from 'crypto';

async function testEdgeTTS() {
  const connectionId = crypto.randomUUID().replace(/-/g, '');
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4&ConnectionId=${connectionId}`;
  
  const ws = new WebSocket(url, {
    headers: {
      'Pragma': 'no-cache',
      'Cache-Control': 'no-cache',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
      'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold'
    }
  });

  const audioChunks = [];

  ws.onopen = () => {
    console.log('WS connection opened successfully!');
    const configMsg = 'Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n' +
      JSON.stringify({
        context: {
          synthesis: {
            audio: {
              metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
              outputFormat: 'audio-24khz-48kbitrate-mono-mp3'
            }
          }
        }
      });
    ws.send(configMsg);

    const requestId = crypto.randomUUID().replace(/-/g, '');
    const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='en-US-JennyNeural'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>NEXCHAT Edge TTS synthesis verified and active.</prosody></voice></speak>`;
    const ssmlMsg = `X-RequestId:${requestId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n${ssml}`;
    ws.send(ssmlMsg);
  };

  ws.onmessage = async (event) => {
    if (typeof event.data === 'string') {
      if (event.data.includes('Path:turn.end')) {
        console.log('Turn complete! Total audio chunks:', audioChunks.length);
        const totalLen = audioChunks.reduce((acc, c) => acc + c.length, 0);
        console.log('Total MP3 bytes received:', totalLen);
        ws.close();
      }
    } else {
      const buf = Buffer.from(await event.data.arrayBuffer());
      const headerLen = buf.readUInt16BE(0);
      const header = buf.subarray(2, 2 + headerLen).toString('utf8');
      if (header.includes('Path:audio')) {
        const audio = buf.subarray(2 + headerLen);
        audioChunks.push(audio);
      }
    }
  };

  ws.onerror = (e) => console.error('WS Error:', e);
  ws.onclose = () => console.log('WS Closed');
}

testEdgeTTS();
