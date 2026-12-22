import {auth,db} from "./firebase.js";
import {signInAnonymously,setPersistence,browserSessionPersistence} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {ref,set,remove,onValue,serverTimestamp,onDisconnect} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
const $=id=>document.getElementById(id);
let uid, room=null, unsubscribe=null, disconnect=null, busy=false;
const status=message=>{$("status").textContent=message};
function controls(){ $("create").disabled=!uid||busy; $("join").disabled=!uid||busy; $("leave").disabled=busy; }
function name(){const n=$("name").value.trim();if(!n||n.length>24)throw new Error("Ange ett namn (1–24 tecken).");return n;}
function code(){const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n%32]).join("");}
async function enter(create){
 if(busy||room)return;busy=true;controls();
 let playerRef, cleanup;
 try{
 const n=name(), c=create?code():$("code").value.trim().toUpperCase();
 if(!/^[A-HJ-NP-Z2-9]{8}$/.test(c))throw new Error("Ange en giltig rumskod med åtta tecken.");
 playerRef=ref(db,"rooms/"+c+"/players/"+uid);
 if(create)await set(ref(db,"rooms/"+c),{host:uid,createdAt:serverTimestamp(),players:{[uid]:{name:n}}});
 else await set(playerRef,{name:n});
 cleanup=onDisconnect(playerRef); await cleanup.remove();
 room=c;disconnect=cleanup;$("room").textContent=c;$("entry").hidden=true;$("lobby").hidden=false;
 unsubscribe=onValue(ref(db,"rooms/"+c+"/players"),snap=>{
 const players=snap.val()||{};$("players").replaceChildren();
 for(const [id,p] of Object.entries(players)){const li=document.createElement("li");li.textContent=p.name+(id===uid?" (du)":"");$("players").append(li);}
 },()=>status("Kunde inte läsa spelrummet."));
 status("Ansluten till spelrummet.");
 }catch(e){if(cleanup)await cleanup.cancel().catch(()=>{});if(playerRef)await remove(playerRef).catch(()=>{});status(e.code==="PERMISSION_DENIED"||e.code==="database/permission-denied"?"Åtkomst nekad. Kontrollera rumskoden och databasreglerna.":e.message);}
 finally{busy=false;controls();}
}
$("create").onclick=()=>enter(true);$("join").onclick=()=>enter(false);
$("leave").onclick=async()=>{if(!room||busy)return;busy=true;controls();try{await remove(ref(db,"rooms/"+room+"/players/"+uid));if(disconnect)await disconnect.cancel();unsubscribe?.();room=null;disconnect=null;$("lobby").hidden=true;$("entry").hidden=false;status("Du har lämnat rummet.");}catch(e){status(e.message);}finally{busy=false;controls();}};
$("copy").onclick=async()=>{try{await navigator.clipboard.writeText(room);status("Rumskoden kopierad.");}catch{status("Kopiera rumskoden manuellt.");}};
try{await setPersistence(auth,browserSessionPersistence);uid=(await signInAnonymously(auth)).user.uid;status("Redo att spela.");controls();}catch(e){status("Anslutningen misslyckades: "+e.message);}
