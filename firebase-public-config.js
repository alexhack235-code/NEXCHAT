/**
 * Firebase Console > Authentication > Settings > Authorized domains:
 * Make sure ALL of the following domains are added:
 *   - nexchat-47326.firebaseapp.com
 *   - nexchat-47326.web.app
 *   - nexchat-drab.vercel.app
 *   - localhost
 * (Also ensure GitHub OAuth App Authorization callback URL is:
 *  https://nexchat-47326.firebaseapp.com/__/auth/handler)
 */
export const firebaseConfig = {
  apiKey: "AIzaSyCfT1UFmoGSAanbIDTLYGeFfPE7uCa74Fw",
  authDomain: "nexchat-47326.firebaseapp.com",
  projectId: "nexchat-47326",
  storageBucket: "nexchat-47326.appspot.com",
  messagingSenderId: "327330605104",
  appId: "1:327330605104:web:ac43bb9adf7e4f1f1065f5",
  databaseURL: "https://nexchat-47326-default-rtdb.firebaseio.com"
};