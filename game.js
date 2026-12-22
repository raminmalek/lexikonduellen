import {auth,db} from "./firebase.js";
import {signInAnonymously,setPersistence,browserSessionPersistence} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {ref,set,get,update,onValue,serverTimestamp,onDisconnect} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
const $=id=>document.getElementById(id);
let uid, room=null, unsubscribe=null, disconnect=null, busy=false, directory={}, directoryReady=false, membership=null;
const status=message=>{$("status").textContent=message};
function controls(){ $("create").disabled=!uid||busy; $("join").disabled=!uid||busy; $("leave").disabled=busy; for(const b of $("roomList").querySelectorAll("button"))b.disabled=!uid||busy; }
function name(){const n=$("name").value.trim();if(!n||n.length>24){$("name").focus();throw new Error("Ange ett namn (1–24 tecken).");}return n;}
function code(){const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n%32]).join("");}
function renderDirectory(){
 const list=$("roomList");list.replaceChildren();
 const entries=Object.entries(directory).filter(([c,p])=>p&&p.host&&p.members?.[p.host]);
 if(!entries.length){list.textContent=directoryReady?"Inga öppna rum. Skapa ett!":"Rumslistan är inte tillgänglig ännu.";return;}
 for(const [c,p] of entries){
 const card=document.createElement("article");card.className="room-card";
 const title=document.createElement("strong");title.textContent=p.name+" – spelrum";
 const info=document.createElement("p");const count=Object.keys(p.members||{}).length;info.textContent=count+(count===1?" spelare":" spelare")+" · Öppet";
 const button=document.createElement("button");button.textContent="Anslut";button.onclick=()=>enter(false,c);button.disabled=!uid||busy;
 card.append(title,info,button);list.append(card);
 }
}
function resetLobby(message){unsubscribe?.();unsubscribe=null;room=null;disconnect=null;membership=null;$("lobby").hidden=true;$("entry").hidden=false;status(message);controls();}
async function enter(create,selectedCode){
 if(busy||room)return;busy=true;controls();
 let cleanup, changes, created=false, joined=false;
 try{
 const n=name(), c=create?code():(selectedCode||$("code").value).trim().toUpperCase();
 if(!/^[A-HJ-NP-Z2-9]{8}$/.test(c))throw new Error("Ange en giltig rumskod med åtta tecken.");
 const roomPath="rooms/"+c, playerPath=roomPath+"/players/"+uid, publicPath="publicRooms/"+c;
 if(create){await set(ref(db,roomPath),{host:uid,createdAt:serverTimestamp(),players:{[uid]:{name:n}}});created=true;changes={[roomPath]:null};}
 else{await set(ref(db,playerPath),{name:n});joined=true;changes={[playerPath]:null};}
 const isPublic=create?!$("private").checked:(await get(ref(db,publicPath))).exists();
 if(isPublic)changes[create?publicPath:publicPath+"/members/"+uid]=null;
 if(isPublic){
 if(create)await set(ref(db,publicPath),{host:uid,name:n,members:{[uid]:true}});
 else await set(ref(db,publicPath+"/members/"+uid),true);
 }
 cleanup=onDisconnect(ref(db));await cleanup.update(changes);
 room=c;membership=changes;disconnect=cleanup;$("room").textContent=c;$("entry").hidden=true;$("lobby").hidden=false;
 unsubscribe=onValue(ref(db,roomPath),snap=>{
 const data=snap.val();if(!data||!data.players?.[uid]){resetLobby("Spelrummet har stängts.");return;}
 $("players").replaceChildren();
 for(const [id,p] of Object.entries(data.players)){const li=document.createElement("li");li.textContent=p.name+(id===uid?" (du)":"")+(id===data.host?" · värd":"");$("players").append(li);}
 },()=>resetLobby("Spelrummet har stängts eller anslutningen förlorats."));
 status("Ansluten till "+(isPublic?"öppet":"privat")+" spelrum.");
 }catch(e){if(cleanup)await cleanup.cancel().catch(()=>{});if((created||joined)&&changes)await update(ref(db),changes).catch(()=>{});status(/permission.denied/i.test(e.code||"")?"Åtkomst nekad. Rummet kan vara stängt eller Firebase-reglerna behöver uppdateras.":e.message);}
 finally{busy=false;controls();}
}
$("create").onclick=()=>enter(true);$("join").onclick=()=>enter(false);
$("leave").onclick=async()=>{if(!room||busy)return;busy=true;controls();try{const cleanup=disconnect;await update(ref(db),membership);if(cleanup)await cleanup.cancel();resetLobby("Du har lämnat rummet.");}catch(e){status(e.message);}finally{busy=false;controls();}};
$("copy").onclick=async()=>{try{await navigator.clipboard.writeText(room);status("Rumskoden kopierad.");}catch{status("Kopiera rumskoden manuellt.");}};
try{await setPersistence(auth,browserSessionPersistence);uid=(await signInAnonymously(auth)).user.uid;status("Redo att spela.");controls();onValue(ref(db,"publicRooms"),snap=>{directory=snap.val()||{};directoryReady=true;renderDirectory();},()=>{directory={};directoryReady=false;renderDirectory();status("Rumslistan kräver de nya Firebase-reglerna.");});}catch(e){status("Anslutningen misslyckades: "+e.message);}
