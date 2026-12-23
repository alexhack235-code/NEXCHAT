/**
 * AstroShift: Beyond Earth — Zero-Dead-End Branching Storyline Engine
 * Exclusive Module: js/astroshift/story_engine.js
 * Attaches to window.AstroShift.story (Three.js r128 + browser APIs, classic script)
 */
(function (global) {
  'use strict';

  const AS = (global.AstroShift = global.AstroShift || {});
  AS.version = AS.version || '2.0.0';
  AS.assetsStatus = AS.assetsStatus || { total: 0, loaded: 0, failed: [], models: {} };
  AS.debug = AS.debug || {};
  AS._hooks = AS._hooks || { init: [], tick: [], onWarp: [] };
  AS._registerHook = AS._registerHook || function (phase, fn) {
    if (typeof fn === 'function' && AS._hooks[phase] && AS._hooks[phase].indexOf(fn) === -1) {
      AS._hooks[phase].push(fn);
    }
  };
  if (typeof AS.init !== 'function') {
    AS.init = function (ctx) { AS._hooks.init.slice().forEach(function (fn) { fn(ctx); }); };
  }
  if (typeof AS.tick !== 'function') {
    AS.tick = function (delta, now) { AS._hooks.tick.slice().forEach(function (fn) { fn(delta, now); }); };
  }
  if (typeof AS.onWarp !== 'function') {
    AS.onWarp = function (worldId, worldDef) { AS._hooks.onWarp.slice().forEach(function (fn) { fn(worldId, worldDef); }); };
  }

  // ============================================================
  // DECLARATIVE BRANCHING NARRATIVE STATE-GRAPH (ZERO DEAD-ENDS)
  // ============================================================
  const STORY_GRAPH = {
    ACT_1_EXODUS: {
      id: 'ACT_1_EXODUS',
      actLabel: 'ACT I // EXODUS',
      title: 'Aegis Mothership Briefing',
      directive: 'Select your opening fleet directive or complete an orbital takeover / implosion defense.',
      prompt: 'Commander, Earth orbit is destabilized and Vela Pulsar telemetry is spiking. Where shall the Aegis Fleet strike first?',
      isEnding: false,
      choices: [
        {
          id: 'DIRECTIVE_EXPAND',
          label: 'SOL CONSOLIDATION',
          sublabel: 'Secure Mars Oblivion & Sol Orbital Belt',
          next: 'ACT_2_FRONTIER',
          flag: { directive: 'EXPAND' }
        },
        {
          id: 'DIRECTIVE_SCIENCE',
          label: 'KEPLER EXPEDITION',
          sublabel: 'Probe Kepler-186f & Pyros Forge Solar Nexus',
          next: 'ACT_2_FRONTIER',
          flag: { directive: 'SCIENCE' }
        },
        {
          id: 'DIRECTIVE_RECON',
          label: 'VELA RECONNAISSANCE',
          sublabel: 'Scout Cryo-Vela IX & the Pulsar Verge',
          next: 'ACT_2_FRONTIER',
          flag: { directive: 'RECON' }
        }
      ],
      eventTransitions: {
        PLANET_TAKEOVER: 'ACT_2_FRONTIER',
        IMPLOSION_SURVIVED: 'ACT_2_FRONTIER'
      }
    },

    ACT_2_FRONTIER: {
      id: 'ACT_2_FRONTIER',
      actLabel: 'ACT II // FRONTIER',
      title: 'Doctrine of the Outer Systems',
      directive: 'Conduct planetary takeovers [T] across contested sectors and define your galactic doctrine.',
      prompt: 'Our vanguard has breached the outer blockade. How will the Aegis Fleet govern newly secured worlds?',
      isEnding: false,
      choices: [
        {
          id: 'BRANCH_CONQUEST',
          label: 'IRON HEGEMONY',
          sublabel: 'Install Imperial orbital garrisons across every sector',
          next: 'ACT_3_PULSAR_CRISIS',
          flag: { doctrine: 'CONQUEST' }
        },
        {
          id: 'BRANCH_ALLIANCE',
          label: 'SOLARIS COMPACT',
          sublabel: 'Forge autonomous colonial alliances & shared shields',
          next: 'ACT_3_PULSAR_CRISIS',
          flag: { doctrine: 'ALLIANCE' }
        },
        {
          id: 'BRANCH_EXPLOIT',
          label: 'DYSON EXTRACTION',
          sublabel: 'Siphon planetary cores into the Mothership matrix',
          next: 'ACT_3_PULSAR_CRISIS',
          flag: { doctrine: 'HARVEST' }
        }
      ],
      eventTransitions: {
        WARP_TO_VELA: 'ACT_3_PULSAR_CRISIS',
        SECOND_OPERATION: 'ACT_3_PULSAR_CRISIS'
      }
    },

    ACT_3_PULSAR_CRISIS: {
      id: 'ACT_3_PULSAR_CRISIS',
      actLabel: 'ACT III // PULSAR CRISIS',
      title: 'Vela Neutron Implosion Protocol',
      directive: 'Harvest energy from the Sun [H], activate ship shields [G], and commit your crisis protocol.',
      prompt: 'Vela Neutron Star is entering critical collapse! What emergency protocol will you execute before convergence?',
      isEnding: false,
      choices: [
        {
          id: 'CHOICE_SAVE_FLEET',
          label: 'SHIELD THE AEGIS FLEET',
          sublabel: 'Channel solar charge into fleet-wide defensive wards',
          next: 'ACT_4_CITADEL_CONVERGENCE',
          flag: { crisisStrategy: 'SAVE_FLEET' }
        },
        {
          id: 'CHOICE_OVERCHARGE_CORE',
          label: 'OVERCHARGE SINGULARITY CORE',
          sublabel: 'Weaponize the relativistic pulsar shockwave',
          next: 'ACT_4_CITADEL_CONVERGENCE',
          flag: { crisisStrategy: 'OVERCHARGE' }
        },
        {
          id: 'CHOICE_EVACUATE',
          label: 'PHOENIX ARK PROTOCOL',
          sublabel: 'Prioritize civilian ark resilience & emergency jump vectors',
          next: 'ACT_4_CITADEL_CONVERGENCE',
          flag: { crisisStrategy: 'EVACUATE' }
        }
      ],
      eventTransitions: {
        CITADEL_APPROACH: 'ACT_4_CITADEL_CONVERGENCE',
        IMPLOSION_SURVIVED: 'ACT_4_CITADEL_CONVERGENCE'
      }
    },

    ACT_4_CITADEL_CONVERGENCE: {
      id: 'ACT_4_CITADEL_CONVERGENCE',
      actLabel: 'ACT IV // CITADEL CONVERGENCE',
      title: 'Fate of Obsidian Citadel & Vela Verge',
      directive: 'Conclude the campaign at Obsidian Citadel or Vela Neutron Verge to seal humanity\'s destiny.',
      prompt: 'All stellar vectors converge at the Obsidian Citadel and Vela Neutron Verge. Issue your final command:',
      isEnding: false,
      choices: [
        {
          id: 'CLIMAX_HEGEMON',
          label: 'ASSERT IMPERIAL SUPREMACY',
          sublabel: 'Claim Galactic Hegemony over Sol, Kepler & Vela',
          next: 'ENDING_GALACTIC_HEGEMON',
          flag: { climax: 'HEGEMON' }
        },
        {
          id: 'CLIMAX_CUSTODIAN',
          label: 'RATIFY SOLARIS ACCORD',
          sublabel: 'Unite all worlds under Solar Shield Custody',
          next: 'ENDING_SOLARIS_CUSTODIAN',
          flag: { climax: 'CUSTODIAN' }
        },
        {
          id: 'CLIMAX_DYSON',
          label: 'IGNITE DYSON MATRIX',
          sublabel: 'Absorb the Pulsar & Planetary Cores into Dyson Ascendancy',
          next: 'ENDING_DYSON_ASCENDANCY',
          flag: { climax: 'DYSON' }
        },
        {
          id: 'CLIMAX_PHOENIX',
          label: 'LAUNCH PHOENIX ARK',
          sublabel: 'Guide survivors beyond the Neutron Horizon',
          next: 'ENDING_PHOENIX_ARK',
          flag: { climax: 'PHOENIX' }
        },
        {
          id: 'CLIMAX_RIFT',
          label: 'DETONATE OVERCHARGED RIFT',
          sublabel: 'Tear open uncharted space with Rogue Singularity energy',
          next: 'ENDING_ROGUE_SINGULARITY',
          flag: { climax: 'RIFT' }
        },
        {
          id: 'CLIMAX_COLLAPSE',
          label: 'WITNESS ABYSSAL COLLAPSE',
          sublabel: 'Yield the sector to the unshielded Neutron Implosion',
          next: 'ENDING_ABYSSAL_COLLAPSE',
          flag: { climax: 'COLLAPSE' }
        }
      ],
      eventTransitions: {
        IMPLOSION_DESTROYED: 'ENDING_ABYSSAL_COLLAPSE',
        CITADEL_RESOLVED: 'ENDING_SOLARIS_CUSTODIAN'
      }
    },

    // ---- 6 DISTINCT TERMINAL ENDINGS ----
    ENDING_GALACTIC_HEGEMON: {
      id: 'ENDING_GALACTIC_HEGEMON',
      actLabel: 'ENDING I / VI',
      title: 'GALACTIC HEGEMON',
      badgeColor: '#ff3366',
      isEnding: true,
      description: 'With Obsidian Citadel conquered and orbital garrisons entrenched from Mars to Vela, the Aegis Fleet establishes an unyielding stellar empire shielded by harvested suns.'
    },
    ENDING_SOLARIS_CUSTODIAN: {
      id: 'ENDING_SOLARIS_CUSTODIAN',
      actLabel: 'ENDING II / VI',
      title: 'SOLARIS CUSTODIAN',
      badgeColor: '#00ff88',
      isEnding: true,
      description: 'Through colonial alliances and mastery of solar-shield harmonics, you deflected the Vela implosion and forged a radiant free federation across three star systems.'
    },
    ENDING_DYSON_ASCENDANCY: {
      id: 'ENDING_DYSON_ASCENDANCY',
      actLabel: 'ENDING III / VI',
      title: 'DYSON ASCENDANCY',
      badgeColor: '#ffcc33',
      isEnding: true,
      description: 'Siphoning planetary cores and channeling the Vela Pulsar into the Aegis matrix, humanity transcends planetary boundaries inside a stellar Dyson Citadel.'
    },
    ENDING_PHOENIX_ARK: {
      id: 'ENDING_PHOENIX_ARK',
      actLabel: 'ENDING IV / VI',
      title: 'PHOENIX ARK',
      badgeColor: '#00f2ff',
      isEnding: true,
      description: 'Rising from hull catastrophe and pulsar firestorms, the Phoenix Ark carries humanity\'s surviving colonies across the galactic rim toward a tranquil new dawn.'
    },
    ENDING_ROGUE_SINGULARITY: {
      id: 'ENDING_ROGUE_SINGULARITY',
      actLabel: 'ENDING V / VI',
      title: 'ROGUE SINGULARITY',
      badgeColor: '#dd77ff',
      isEnding: true,
      description: 'Overcharging the pulsar core tears open a shimmering wormhole beyond Vela Verge. The Aegis Mothership vanishes into uncharted hyper-dimensions as a legend.'
    },
    ENDING_ABYSSAL_COLLAPSE: {
      id: 'ENDING_ABYSSAL_COLLAPSE',
      actLabel: 'ENDING VI / VI',
      title: 'ABYSSAL COLLAPSE',
      badgeColor: '#ff2244',
      isEnding: true,
      description: 'Caught without sufficient solar shield charge during the Neutron Star Implosion, the fleet shatters into cosmic dust—leaving an echo in the dark for the next cycle.'
    }
  };

  // ============================================================
  // CAMPAIGN STATE
  // ============================================================
  const storyState = {
    ctx: null,
    initialized: false,
    currentNodeId: 'ACT_1_EXODUS',
    history: ['ACT_1_EXODUS'],
    flags: {
      directive: null,
      doctrine: null,
      crisisStrategy: null,
      climax: null
    },
    stats: {
      implosionsSurvived: 0,
      implosionsDestroyed: 0,
      phoenixRecoveries: 0,
      warpsCount: 0,
      visitedVela: false,
      spaceEventsEncountered: 0,
      piratesDefeated: 0
    },
    keyBound: false,
    uiBound: false
  };

  // ============================================================
  // GRAPH VALIDATOR (EXHAUSTIVE BFS/DFS REACHABILITY)
  // ============================================================
  function validateGraph() {
    const startId = 'ACT_1_EXODUS';
    const allIds = Object.keys(STORY_GRAPH);
    const visited = {};
    const queue = [startId];
    visited[startId] = true;

    function getOutEdges(node) {
      const edges = [];
      if (Array.isArray(node.choices)) {
        node.choices.forEach((c) => {
          if (c && c.next) edges.push(c.next);
        });
      }
      if (node.eventTransitions) {
        Object.keys(node.eventTransitions).forEach((ev) => {
          const target = node.eventTransitions[ev];
          if (target) edges.push(target);
        });
      }
      return edges;
    }

    while (queue.length > 0) {
      const id = queue.shift();
      const node = STORY_GRAPH[id];
      if (!node) continue;
      getOutEdges(node).forEach((nextId) => {
        if (STORY_GRAPH[nextId] && !visited[nextId]) {
          visited[nextId] = true;
          queue.push(nextId);
        }
      });
    }

    const reachableEndings = allIds.filter((id) => STORY_GRAPH[id].isEnding && visited[id]);
    const deadEnds = [];

    allIds.forEach((id) => {
      const node = STORY_GRAPH[id];
      if (node.isEnding) return;
      const edges = getOutEdges(node).filter((t) => !!STORY_GRAPH[t]);
      if (edges.length === 0) {
        deadEnds.push(id);
        return;
      }
      // Also check that at least one terminal ending is reachable from this node
      const subVis = {};
      const subQ = [id];
      subVis[id] = true;
      let reachesEnding = false;
      while (subQ.length > 0) {
        const cur = subQ.shift();
        const curNode = STORY_GRAPH[cur];
        if (curNode && curNode.isEnding) {
          reachesEnding = true;
          break;
        }
        getOutEdges(curNode).forEach((nxt) => {
          if (STORY_GRAPH[nxt] && !subVis[nxt]) {
            subVis[nxt] = true;
            subQ.push(nxt);
          }
        });
      }
      if (!reachesEnding) deadEnds.push(id);
    });

    // Count distinct simple paths from ACT_1_EXODUS to any ending
    let totalPaths = 0;
    function countDFS(nodeId, pathSet) {
      const node = STORY_GRAPH[nodeId];
      if (!node) return;
      if (node.isEnding) {
        totalPaths += 1;
        return;
      }
      const uniqueNext = [];
      getOutEdges(node).forEach((nxt) => {
        if (uniqueNext.indexOf(nxt) === -1 && !pathSet[nxt]) uniqueNext.push(nxt);
      });
      uniqueNext.forEach((nxt) => {
        pathSet[nxt] = true;
        countDFS(nxt, pathSet);
        delete pathSet[nxt];
      });
    }
    const initSet = {};
    initSet[startId] = true;
    countDFS(startId, initSet);

    return {
      valid: deadEnds.length === 0 && reachableEndings.length === 6,
      reachableEndings,
      deadEnds,
      totalPaths,
      nodeCount: allIds.length
    };
  }

  // ============================================================
  // UI RENDERING & MODALS
  // ============================================================
  function bindStoryUI() {
    if (storyState.uiBound || typeof global.document === 'undefined') return;
    storyState.uiBound = true;

    const bind = (id, fn) => {
      const el = global.document.getElementById(id);
      if (el && !el._storyBound) {
        el._storyBound = true;
        el.addEventListener('click', fn);
      }
    };

    bind('btn-open-story', () => openChoiceModal());
    bind('btn-story-choice-close', () => closeChoiceModal());
    bind('btn-story-replay-act3', () => replayFromAct3());
    bind('btn-story-new-campaign', () => resetCampaign());
  }

  function updateStoryHUD() {
    if (typeof global.document === 'undefined') return;
    const node = STORY_GRAPH[storyState.currentNodeId];
    if (!node) return;

    const actEl = global.document.getElementById('story-act-badge');
    const dirEl = global.document.getElementById('story-directive-text');
    const statsEl = global.document.getElementById('story-stats-line');

    if (actEl) actEl.textContent = node.actLabel + ' // ' + node.title.toUpperCase();
    if (dirEl) dirEl.textContent = node.directive || node.description || '';

    if (statsEl) {
      const counts = AS.systems && typeof AS.systems.getCampaignCounts === 'function'
        ? AS.systems.getCampaignCounts()
        : { conquered: 0, allied: 0, harvested: 0 };
      statsEl.textContent =
        'CONQUERED: ' + counts.conquered +
        ' | ALLIED: ' + counts.allied +
        ' | HARVESTED: ' + counts.harvested +
        ' | SURVIVED: ' + storyState.stats.implosionsSurvived;
    }
  }

  function openChoiceModal() {
    if (typeof global.document === 'undefined') return;
    bindStoryUI();
    const node = STORY_GRAPH[storyState.currentNodeId];
    if (!node) return;
    if (node.isEnding) {
      openEndingModal(node.id);
      return;
    }

    const modal = global.document.getElementById('story-choice-modal');
    if (!modal) return;

    const actEl = global.document.getElementById('story-choice-act');
    const titleEl = global.document.getElementById('story-choice-title');
    const descEl = global.document.getElementById('story-choice-desc');
    const box = global.document.getElementById('story-choices-container');

    if (actEl) actEl.textContent = node.actLabel;
    if (titleEl) titleEl.textContent = node.title;
    if (descEl) descEl.textContent = node.prompt || node.directive;

    if (box) {
      box.innerHTML = '';
      (node.choices || []).forEach((ch) => {
        const btn = global.document.createElement('button');
        btn.type = 'button';
        btn.className = 'story-choice-btn';
        btn.dataset.choiceId = ch.id;
        btn.style.cssText =
          'width:100%; text-align:left; padding:12px 14px; border-radius:10px; border:1px solid rgba(0,242,255,0.35); ' +
          'background:rgba(8,22,40,0.9); color:#e6f4ff; cursor:pointer; display:flex; flex-direction:column; gap:3px; margin-bottom:8px;';
        btn.innerHTML =
          '<span style="font-family:Orbitron,sans-serif; font-size:12px; font-weight:800; color:#00f2ff;">' + ch.label + '</span>' +
          '<span style="font-size:11px; color:#9bb6d0;">' + ch.sublabel + '</span>';
        btn.addEventListener('click', () => choose(ch.id));
        box.appendChild(btn);
      });
    }

    if (global.document.exitPointerLock) {
      try { global.document.exitPointerLock(); } catch (e) {}
    }
    modal.classList.add('visible');
    modal.style.display = 'flex';
  }

  function closeChoiceModal() {
    if (typeof global.document === 'undefined') return;
    const modal = global.document.getElementById('story-choice-modal');
    if (modal) {
      modal.classList.remove('visible');
      modal.style.display = 'none';
    }
  }

  function openEndingModal(endingId) {
    if (typeof global.document === 'undefined') return;
    bindStoryUI();
    closeChoiceModal();
    const node = STORY_GRAPH[endingId || storyState.currentNodeId];
    if (!node || !node.isEnding) return;

    const modal = global.document.getElementById('story-ending-modal');
    if (!modal) return;

    const badgeEl = global.document.getElementById('story-ending-badge');
    const titleEl = global.document.getElementById('story-ending-title');
    const descEl = global.document.getElementById('story-ending-desc');
    const statsEl = global.document.getElementById('story-ending-stats');

    if (badgeEl) {
      badgeEl.textContent = node.actLabel;
      badgeEl.style.color = node.badgeColor || '#00f2ff';
    }
    if (titleEl) {
      titleEl.textContent = node.title;
      titleEl.style.color = node.badgeColor || '#ffffff';
    }
    if (descEl) descEl.textContent = node.description;

    if (statsEl) {
      const counts = AS.systems && typeof AS.systems.getCampaignCounts === 'function'
        ? AS.systems.getCampaignCounts()
        : { conquered: 0, allied: 0, harvested: 0 };
      const tokens = storyState.ctx && storyState.ctx.gameState ? storyState.ctx.gameState.tokens : 0;
      statsEl.innerHTML =
        '<div>CONQUERED SECTORS: <strong>' + counts.conquered + '</strong></div>' +
        '<div>ALLIED SECTORS: <strong>' + counts.allied + '</strong></div>' +
        '<div>HARVESTED CORES: <strong>' + counts.harvested + '</strong></div>' +
        '<div>IMPLOSIONS SURVIVED: <strong>' + storyState.stats.implosionsSurvived + '</strong></div>' +
        '<div>CAMPAIGN CREDITS: <strong>' + (tokens || 0).toLocaleString() + ' NEX</strong></div>' +
        '<div>STORY PATH: <strong>' + storyState.history.join(' → ') + '</strong></div>';
    }

    if (global.document.exitPointerLock) {
      try { global.document.exitPointerLock(); } catch (e) {}
    }
    modal.classList.add('visible');
    modal.style.display = 'flex';
  }

  function closeEndingModal() {
    if (typeof global.document === 'undefined') return;
    const modal = global.document.getElementById('story-ending-modal');
    if (modal) {
      modal.classList.remove('visible');
      modal.style.display = 'none';
    }
  }

  // ============================================================
  // TRANSITIONS & EVENT RESOLUTION
  // ============================================================
  function transitionTo(nodeId) {
    if (!STORY_GRAPH[nodeId]) return null;
    storyState.currentNodeId = nodeId;
    if (storyState.history[storyState.history.length - 1] !== nodeId) {
      storyState.history.push(nodeId);
    }

    const node = STORY_GRAPH[nodeId];
    updateStoryHUD();

    if (node.isEnding) {
      openEndingModal(nodeId);
    } else if (typeof global.document !== 'undefined') {
      const modal = global.document.getElementById('story-choice-modal');
      if (modal && modal.classList.contains('visible')) {
        openChoiceModal();
      }
    }
    return node;
  }

  function choose(choiceId) {
    const node = STORY_GRAPH[storyState.currentNodeId];
    if (!node || !Array.isArray(node.choices)) return null;
    const choice = node.choices.find((c) => c.id === choiceId);
    if (!choice) return null;

    if (choice.flag) {
      Object.assign(storyState.flags, choice.flag);
    }

    const nextNode = transitionTo(choice.next);
    if (nextNode && !nextNode.isEnding) {
      closeChoiceModal();
    }
    return nextNode;
  }

  function resolveRecommendedEnding() {
    const counts = AS.systems && typeof AS.systems.getCampaignCounts === 'function'
      ? AS.systems.getCampaignCounts()
      : { conquered: 0, allied: 0, harvested: 0 };

    if (storyState.flags.crisisStrategy === 'OVERCHARGE') {
      return 'ENDING_ROGUE_SINGULARITY';
    }
    if (storyState.flags.crisisStrategy === 'EVACUATE' || storyState.stats.phoenixRecoveries > 0) {
      if (counts.conquered === 0 && counts.harvested === 0) return 'ENDING_PHOENIX_ARK';
    }
    if (counts.harvested > counts.conquered && counts.harvested >= counts.allied && counts.harvested > 0) {
      return 'ENDING_DYSON_ASCENDANCY';
    }
    if (counts.conquered > counts.allied && counts.conquered >= counts.harvested && counts.conquered > 0) {
      return 'ENDING_GALACTIC_HEGEMON';
    }
    if (counts.allied > 0 || storyState.flags.doctrine === 'ALLIANCE') {
      return 'ENDING_SOLARIS_CUSTODIAN';
    }
    if (storyState.flags.doctrine === 'HARVEST') return 'ENDING_DYSON_ASCENDANCY';
    if (storyState.flags.doctrine === 'CONQUEST') return 'ENDING_GALACTIC_HEGEMON';
    return 'ENDING_PHOENIX_ARK';
  }

  function recordEvent(eventType, payload) {
    const data = payload || {};
    const cur = storyState.currentNodeId;

    if (eventType === 'IMPLOSION_SURVIVED') {
      storyState.stats.implosionsSurvived += 1;
      if (cur === 'ACT_1_EXODUS') {
        transitionTo('ACT_2_FRONTIER');
      } else if (cur === 'ACT_3_PULSAR_CRISIS') {
        transitionTo('ACT_4_CITADEL_CONVERGENCE');
      }
    } else if (eventType === 'IMPLOSION_DESTROYED') {
      storyState.stats.implosionsDestroyed += 1;
      if (cur === 'ACT_4_CITADEL_CONVERGENCE') {
        // Keep ship-destroyed overlay visible for Phoenix Recovery option unless accepted
        updateStoryHUD();
        return;
      }
    } else if (eventType === 'PHOENIX_RECOVERY') {
      storyState.stats.phoenixRecoveries += 1;
    } else if (eventType === 'SPACE_EVENT') {
      storyState.stats.spaceEventsEncountered += 1;
      if (data.subEvent === 'PIRATE_DEFEATED') storyState.stats.piratesDefeated += 1;
    } else if (eventType === 'WARP_WORLD') {
      storyState.stats.warpsCount += 1;
      const wid = data.worldId;
      if (wid === 'cryovela' || wid === 'obsidian' || wid === 'singularity') {
        storyState.stats.visitedVela = true;
        if (cur === 'ACT_2_FRONTIER') {
          transitionTo('ACT_3_PULSAR_CRISIS');
        } else if (cur === 'ACT_3_PULSAR_CRISIS' && (wid === 'obsidian' || wid === 'singularity')) {
          transitionTo('ACT_4_CITADEL_CONVERGENCE');
        }
      }
    } else if (eventType === 'PLANET_TAKEOVER') {
      const counts = AS.systems && typeof AS.systems.getCampaignCounts === 'function'
        ? AS.systems.getCampaignCounts()
        : { contestedCompleted: 1 };
      if (cur === 'ACT_1_EXODUS') {
        transitionTo('ACT_2_FRONTIER');
      } else if (cur === 'ACT_2_FRONTIER' && (counts.contestedCompleted >= 2 || storyState.stats.visitedVela)) {
        transitionTo('ACT_3_PULSAR_CRISIS');
      } else if (cur === 'ACT_4_CITADEL_CONVERGENCE' && (data.worldId === 'obsidian' || data.worldId === 'singularity')) {
        transitionTo(resolveRecommendedEnding());
      }
    }

    updateStoryHUD();
  }

  function triggerAbyssalEnding() {
    transitionTo('ENDING_ABYSSAL_COLLAPSE');
  }

  function replayFromAct3() {
    closeEndingModal();
    if (typeof global.document !== 'undefined') {
      const destroyed = global.document.getElementById('ship-destroyed-overlay');
      if (destroyed) {
        destroyed.classList.remove('visible');
        destroyed.style.display = 'none';
      }
    }
    if (AS.hazard && typeof AS.hazard.recoverFromDestruction === 'function') {
      AS.hazard.recoverFromDestruction({ silent: true });
      AS.hazard.setShield(35);
    }
    storyState.currentNodeId = 'ACT_3_PULSAR_CRISIS';
    const act3Idx = storyState.history.indexOf('ACT_3_PULSAR_CRISIS');
    if (act3Idx >= 0) {
      storyState.history = storyState.history.slice(0, act3Idx + 1);
    } else {
      storyState.history.push('ACT_3_PULSAR_CRISIS');
    }
    storyState.flags.crisisStrategy = null;
    storyState.flags.climax = null;
    updateStoryHUD();
    openChoiceModal();
  }

  function resetCampaign() {
    closeEndingModal();
    closeChoiceModal();
    storyState.currentNodeId = 'ACT_1_EXODUS';
    storyState.history = ['ACT_1_EXODUS'];
    storyState.flags = { directive: null, doctrine: null, crisisStrategy: null, climax: null };
    if (AS.systems && typeof AS.systems.resetTakeovers === 'function') {
      AS.systems.resetTakeovers();
    }
    if (AS.hazard && typeof AS.hazard.recoverFromDestruction === 'function') {
      AS.hazard.recoverFromDestruction({ silent: true });
      AS.hazard.setShield(20);
    } else if (AS.events && typeof AS.events.clearAll === 'function') {
      AS.events.clearAll();
    }
    storyState.stats = {
      implosionsSurvived: 0,
      implosionsDestroyed: 0,
      phoenixRecoveries: 0,
      warpsCount: 0,
      visitedVela: false,
      spaceEventsEncountered: 0,
      piratesDefeated: 0
    };
    updateStoryHUD();
  }

  // ============================================================
  // LIFECYCLE
  // ============================================================
  function init(ctx) {
    if (storyState.ctx === ctx && storyState.initialized) return;
    storyState.ctx = ctx;
    storyState.initialized = true;

    if (!storyState.keyBound && typeof global.addEventListener === 'function') {
      storyState.keyBound = true;
      global.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
        if (e.code === 'KeyJ' && !e.repeat) {
          const modal = global.document && global.document.getElementById('story-choice-modal');
          if (modal && modal.classList.contains('visible')) closeChoiceModal();
          else openChoiceModal();
        }
      });
    }

    bindStoryUI();
    updateStoryHUD();
  }

  function tick() {
    // Event-driven state graph; HUD stays synchronized via transitions & recordEvent
  }

  function onWarp(worldId) {
    if (!storyState.initialized) return;
    updateStoryHUD();
    if (worldId === 'obsidian' || worldId === 'singularity') {
      if (storyState.currentNodeId === 'ACT_3_PULSAR_CRISIS') {
        transitionTo('ACT_4_CITADEL_CONVERGENCE');
      }
    }
  }

  const storyAPI = {
    GRAPH: STORY_GRAPH,
    init,
    tick,
    onWarp,
    choose,
    transitionTo,
    recordEvent,
    triggerAbyssalEnding,
    openChoiceModal,
    closeChoiceModal,
    openEndingModal,
    closeEndingModal,
    replayFromAct3,
    resetCampaign,
    validateGraph,
    getState() {
      return {
        currentNodeId: storyState.currentNodeId,
        currentNode: STORY_GRAPH[storyState.currentNodeId] || null,
        history: storyState.history.slice(),
        flags: Object.assign({}, storyState.flags),
        stats: Object.assign({}, storyState.stats)
      };
    }
  };

  AS.story = storyAPI;

  // Unified debug snapshot aggregating M4 + M5 state
  AS.debug.getStateSnapshot = function () {
    const gs = storyState.ctx && storyState.ctx.gameState;
    return {
      version: AS.version,
      world: gs ? gs.currentWorld : null,
      flightMode: gs ? gs.flightMode : null,
      health: gs ? gs.health : null,
      shield: gs ? gs.shield : null,
      shieldActive: gs ? !!gs.shieldActive : false,
      solarEnergy: gs ? gs.solarEnergy : null,
      tokens: gs ? gs.tokens : null,
      hazard: AS.hazard ? AS.hazard.getState() : null,
      takeovers: AS.systems ? AS.systems.getAllTakeovers() : null,
      story: storyAPI.getState(),
      assetsStatus: AS.assetsStatus
    };
  };

  AS._registerHook('init', init);
  AS._registerHook('tick', tick);
  AS._registerHook('onWarp', onWarp);
})(typeof window !== 'undefined' ? window : globalThis);
