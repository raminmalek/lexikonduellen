import {words} from "./words.js";
import {biologyWords} from "./biology-words.js?v=047";
import {medicalWords} from "./medical-words.js?v=046";
import {slangWords} from "./slang-words.js";
import {hpWords} from "./hp-words.js?v=043";
import {auth,db} from "./firebase.js";
import {signInAnonymously,setPersistence,browserLocalPersistence} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {ref,set,update,onValue,get,serverTimestamp,onDisconnect} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
const $=id=>document.getElementById(id);
let profile=null,profileBusy=false;
let records={},names={},rankReady=false,rankError=false,rankWeek='',rankKey='',savingResult=false,resultAttempt=0;
let current=null, offset=0, pending=new Map(), startBusy=false;
let uid, room=null, unsubscribe=null, disconnect=null, busy=false, directory={}, directoryReady=false, membership=null;
const status=message=>{$("status").textContent=message};
function controls(){ $("create").disabled=!uid||busy||!profile; $("leave").disabled=busy; for(const b of $("roomList").querySelectorAll("button"))b.disabled=!uid||busy||!profile; $("saveProfile").disabled=!uid||profileBusy; }
function name(){if(!profile)throw new Error("Spara ett spelarnamn först.");return profile.name;}
function renderProfile(){
 $("profileName").textContent=profile?.name||"Ny spelare";
 $("profileEdit").hidden=!!profile;
 $("changeName").hidden=!profile;
 $("profileHint").textContent=profile?"Din anonyma profil är sparad i den här webbläsaren.":"Välj ett namn för att skapa din spelarprofil.";
 controls();
}
$("changeName").onclick=()=>{$("name").value=profile?.name||"";$("profileEdit").hidden=false;$("name").focus();};
$("saveProfile").onclick=async()=>{
 if(!uid||profileBusy)return;
 const n=$("name").value.trim();
 if(!n||n.length>24){status("Ange ett namn (1–24 tecken).");return;}
 profileBusy=true;controls();
 try{await set(ref(db,"profiles/"+uid+"/name"),n);profile={name:n};renderProfile();status("Spelarnamnet sparat.");}
 catch(e){status("Kunde inte spara profilen: "+e.message);}
 finally{profileBusy=false;controls();}
};
function code(){const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n%32]).join("");}
function renderDirectory(){
 const list=$("roomList");list.replaceChildren();
 const entries=Object.entries(directory).filter(([c,p])=>p&&p.host&&p.members?.[p.host]);
 if(!entries.length){list.textContent=directoryReady?"Inga öppna rum. Skapa ett!":"Rumslistan är inte tillgänglig ännu.";return;}
 for(const [c,p] of entries){
 const card=document.createElement("article");card.className="room-card";
 const title=document.createElement("strong");title.textContent=p.name+" – spelrum";
 const info=document.createElement("p");const count=Object.keys(p.members||{}).length;info.textContent=count+" spelare · "+(p.started?"Pågående match":"Öppet");
 const button=document.createElement("button");button.textContent=p.started?"Anslut till pågående duell":"Anslut";button.onclick=()=>enter(false,c);button.dataset.started=String(!!p.started);button.disabled=!uid||busy||!profile;
 card.append(title,info,button);list.append(card);
 }
}
function resetLobby(message){unsubscribe?.();unsubscribe=null;room=null;current=null;pending.clear();$("match").hidden=true;$("matchSetup").hidden=true;disconnect=null;membership=null;$("lobby").hidden=true;$("entry").hidden=false;status(message);controls();}
async function enter(create,selectedCode){
 if(busy||room||!profile)return;busy=true;controls();
 let cleanup, changes, created=false, joined=false, stage='kontrollerar spelarnamnet';
 try{
 const n=name(), c=create?code():selectedCode;
 if(!create&&(!directory[c]?.members?.[directory[c]?.host]))throw new Error("Rummet är inte längre öppet.");
 if(!/^[A-HJ-NP-Z2-9]{8}$/.test(c))throw new Error("Rummet är inte tillgängligt.");
 const roomPath="rooms/"+c, playerPath=roomPath+"/players/"+uid, publicPath="publicRooms/"+c;
 stage=create?"skapar spelrummet":"ansluter spelaren";
 if(create){await set(ref(db,roomPath),{host:uid,createdAt:serverTimestamp(),players:{[uid]:{name:n,joinedAt:serverTimestamp()}}});created=true;changes={[roomPath]:null};}
 else{await set(ref(db,playerPath),{name:n,joinedAt:serverTimestamp()});joined=true;changes={[playerPath]:null};}
 const isPublic=true;
 if(isPublic)changes[create?publicPath:publicPath+"/members/"+uid]=null;
 stage="uppdaterar den offentliga rumslistan";
 if(isPublic){
 if(create)await set(ref(db,publicPath),{host:uid,name:n,members:{[uid]:true}});
 else await set(ref(db,publicPath+"/members/"+uid),true);
 }
 stage="registrerar frånkopplingshantering";
 cleanup=onDisconnect(ref(db));await cleanup.update(changes);
 room=c;membership=changes;disconnect=cleanup;$("room").textContent=(create?n:directory[c]?.name||"Öppet")+" – spelrum";$("entry").hidden=true;$("lobby").hidden=false;
 unsubscribe=onValue(ref(db,roomPath),snap=>{
 const data=snap.val();if(!data||!data.players?.[uid]){resetLobby("Spelrummet har stängts.");return;}
 if(current?.match?.startedAt!==data.match?.startedAt){pending.clear();lastKey="";lastScoreKey="";}
 current=data;renderBots();renderMatch();
 $("players").replaceChildren();
 for(const [id,p] of Object.entries(data.players)){const li=document.createElement("li");li.textContent=p.name+(id===uid?" (du)":"")+(id===data.host?" · värd":"")+(data.match&&firstQuestion(p,data.match)>0?" · Sen anslutning":"");$("players").append(li);}
 },()=>resetLobby("Spelrummet har stängts eller anslutningen förlorats."));
 status("Ansluten till spelrummet.");
 }catch(e){if(cleanup)await cleanup.cancel().catch(()=>{});if((created||joined)&&changes)await update(ref(db),changes).catch(()=>{});status("Fel när spelet "+stage+": "+(e.code||"")+" "+e.message); console.error("Room operation failed",stage,e);}
 finally{busy=false;controls();}
}
$("create").onclick=()=>enter(true);
$("leave").onclick=async()=>{if(!room||busy)return;busy=true;controls();try{const cleanup=disconnect;await update(ref(db),membership);if(cleanup)await cleanup.cancel();resetLobby("Du har lämnat rummet.");}catch(e){status(e.message);}finally{busy=false;controls();}};
onValue(ref(db,".info/serverTimeOffset"),s=>{offset=s.val()||0;});


const banks={chatgpt:words,slang:slangWords,hp:hpWords,biology:biologyWords,medicine:medicalWords};
function selectedBank(){return banks[$("category").value]||words;}
function syncAmount(){
 const amount=$("amount"),max=selectedBank().length;
 for(const option of amount.options)option.disabled=Number(option.value)>max;
 if(Number(amount.value)>max)amount.value=String(Math.max(...Array.from(amount.options).map(o=>Number(o.value)).filter(v=>v<=max)));
}
$("category").addEventListener("change",syncAmount);
syncAmount();
const GAP=4000;
const botLevels=[
 {name:"Nybörjaren",p:.35,min:7,max:14},
 {name:"Gymnasisten",p:.55,min:5,max:12},
 {name:"Akademikern",p:.75,min:3,max:10},
 {name:"Lexikografen",p:.90,min:2,max:7},
 {name:"Oraklet",p:.98,min:.5,max:4}
];
let botBusy=false,botListKey="";
function renderBots(){
 const bots=current?.bots||{},host=current?.host===uid&&!!current&&!current.match;
 const key=JSON.stringify([room,bots,host,botBusy]);
 if(key===botListKey)return;botListKey=key;
 $("botControls").hidden=!host;
 $("addBot").disabled=botBusy||Object.keys(bots).length>=5;
 $("botList").replaceChildren(...Object.entries(bots).map(([id,level])=>{
 const li=document.createElement("li");li.className="bot-row";
 const text=document.createElement("span");text.textContent="🤖 "+botLevels[level].name+" · Datorspelare";li.append(text);
 if(host){const b=document.createElement("button");b.type="button";b.textContent="Ta bort";b.disabled=botBusy;b.onclick=()=>changeBot(id,null);li.append(b);}return li;
 }));
}
async function changeBot(id,level){
 if(!room||current?.host!==uid||current.match||botBusy||startBusy)return;
 botBusy=true;renderBots();
 try{await set(ref(db,"rooms/"+room+"/bots/"+id),level);}
 catch(e){status("Kunde inte ändra datorspelare: "+e.message);}
 finally{botBusy=false;renderBots();}
}
$("addBot").onclick=()=>{const id=Array.from({length:5},(_,i)=>"bot"+i).find(id=>current?.bots?.[id]===undefined);if(id)changeBot(id,Number($("botLevel").value));};
function botRandom(seed,index,salt){
 let x=(seed ^ Math.imul(index+1,0x9e3779b1) ^ Math.imul(salt+1,0x85ebca6b))>>>0;
 x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);
 return ((x^(x>>>16))>>>0)/4294967296;
}
function botTotals(m,index,phase,done){
 const questions=Object.values(m.questions);
 return Object.entries(m.bots||{}).map(([id,b])=>{
 const l=botLevels[b.level];let score=0,right=0;
 questions.forEach((q,i)=>{
 if(!done&&(i>index||i===index&&phase!=="reveal"))return;
 const delay=(l.min+(l.max-l.min)*botRandom(b.seed,i,1))/15*m.duration*1000;
 if(botRandom(b.seed,i,0)<l.p){right++;score+=500+Math.round(500*(1-delay/(m.duration*1000)));}
 });
 return {id:"computer-"+id,name:"🤖 "+l.name,score,right,first:0,bot:true};
 });
}
function firstQuestion(p,m){return Math.max(0,Math.ceil(((p?.joinedAt||0)-m.startedAt)/(m.duration*1000+GAP)));}
const now=()=>Date.now()+offset;
function shuffle(list){const a=[...list];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
$("start").onclick=async()=>{
 if(!room||current?.host!==uid||current.match||startBusy||botBusy)return;
 startBusy=true;$("start").disabled=true;
 try{
 const duration=Number($("duration").value),amount=Number($("amount").value);
 const bank=selectedBank();
 if(amount>bank.length)throw new Error("För många frågor för den valda ordbanken.");
 const questions=shuffle(bank).slice(0,amount).map(w=>{const options=shuffle([w.correct,...w.wrong]);return {word:w.word,options,correct:options.indexOf(w.correct)};});
 const bots=Object.fromEntries(Object.entries(current.bots||{}).map(([id,level])=>[id,{level,seed:crypto.getRandomValues(new Uint32Array(1))[0]}]));
 const match={startedAt:Math.round(now()+3000),duration,questions,id:code(),roster:Object.fromEntries(Object.keys(current.players).map(id=>[id,true]))};
 if(Object.keys(bots).length)match.bots=bots;
 await update(ref(db),{["rooms/"+room+"/match"]:match,["publicRooms/"+room+"/started"]:true});
 }catch(e){status("Kunde inte starta matchen: "+(e.code||"")+" "+e.message+" Kontrollera att reglerna för ranking är publicerade.");console.error("Match start failed",e);}finally{startBusy=false;$("start").disabled=false;}
};
let lastKey="",lastScoreKey="";
function weekOf(ms){
 const parts=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Stockholm",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(ms));
 const val=t=>Number(parts.find(p=>p.type===t).value);
 const d=new Date(Date.UTC(val("year"),val("month")-1,val("day")));
 d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
 return d.toISOString().slice(0,10);
}
function renderRanking(){
 const select=$("rankWeek"),currentWeek=weekOf(now());
 const weeks=new Set([currentWeek]),matches=[];
 for(const bucket of Object.values(records))for(const rec of Object.values(bucket||{})){
  if(!rec?.endedAt||!rec.scores||Object.keys(rec.scores).length<2)continue;
  const w=weekOf(rec.endedAt);weeks.add(w);matches.push([w,rec]);
 }
 const options=[...weeks].sort().reverse();
 const key=options.join(",");if(select.dataset.key!==key){const prev=select.value;select.replaceChildren(...options.map(w=>{const o=document.createElement("option");o.value=w;o.textContent=w===currentWeek?"Denna vecka · "+w:w;o.selected=w===(rankWeek||currentWeek);return o;}));select.dataset.key=key;if(prev&&rankWeek&&options.includes(prev))select.value=prev;}
 const chosen=rankWeek||currentWeek,stats={};
 for(const [w,rec] of matches){if(w!==chosen)continue;const scores=Object.entries(rec.scores);const best=Math.max(...scores.map(([,s])=>s));if(best<0)continue;const tied=scores.filter(([,s])=>s===best).length>1;
 for(const [id,s] of scores){const a=stats[id]??={id,w:0,l:0,d:0};if(s===best){if(tied)a.d++;else a.w++;}else a.l++;}}
 const ratio=a=>a.w+a.l?a.w/(a.w+a.l):-1;
 const sorted=Object.values(stats).sort((a,b)=>ratio(b)-ratio(a)||b.w-a.w||a.id.localeCompare(b.id));
 const out=JSON.stringify([chosen,sorted,names,rankReady,rankError]);if(out===rankKey)return;rankKey=out;
 $("rankMessage").textContent=rankError?"Rankingen kräver de nya Firebase-reglerna.":!rankReady?"Hämtar ranking…":!sorted.length?"Inga rankinggrundande matcher denna vecka.":"Vinster – förluster – oavgjorda. Oavgjorda påverkar inte vinstprocenten.";
 $("rankRows").replaceChildren(...sorted.map((a,i)=>{const tr=document.createElement("tr");for(const v of [String(i+1), (names[a.id]?.name||"Okänd spelare")+(a.id===uid?" (du)":""),a.w+"–"+a.l+"–"+a.d,ratio(a)<0?"–":Math.round(ratio(a)*100)+" %"]){const td=document.createElement("td");td.textContent=v;tr.append(td);}return tr;}));
}
$("rankWeek").onchange=()=>{rankWeek=$("rankWeek").value===weekOf(now())?"":$("rankWeek").value;renderRanking();};
function rankScores(m,data){
 const scores={},span=m.duration*1000+GAP;
 for(const id of Object.keys(m.roster||{})){
  if(!data.players?.[id]||firstQuestion(data.players[id],m)>0){scores[id]=-1;continue;}
  let score=0;Object.values(m.questions).forEach((q,i)=>{const a=data.answers?.[i]?.[id];if(!a)return;const ms=a.at-m.startedAt-i*span;if(a.choice===q.correct&&ms>=0&&ms<m.duration*1000)score+=500+Math.round(500*(1-ms/(m.duration*1000)));});scores[id]=score;
 }return scores;
}
async function saveResult(){
 const m=current?.match,c=room;if(!c||!m?.id||!m.roster?.[uid])return false;
 const endedAt=m.startedAt+Object.values(m.questions).length*(m.duration*1000+GAP);
 if(now()<endedAt)return false;
 const path=ref(db,"rankedMatches/"+c+"/"+m.id);
 try{if((await get(path)).exists())return true;await set(path,{endedAt,scores:rankScores(m,current)});return true;}
 catch(e){try{if((await get(path)).exists())return true;}catch{}status("Rankingen kunde inte sparas: "+e.message);return false;}
}
function maybeSave(m){
 if(!m.id||!m.roster?.[uid]||records[room]?.[m.id]||savingResult||Date.now()<resultAttempt)return;
 savingResult=true;resultAttempt=Date.now()+3000;saveResult().finally(()=>{savingResult=false;});
}
function renderMatch(){
 const m=current?.match;
 $("matchSetup").hidden=!current||current.host!==uid||!!m;
 $("match").hidden=!m;
 $("playerList").hidden=!!m;
 document.body.classList.toggle("in-match",!!m);
 if(!m){renderBots();lastKey="";lastScoreKey="";$("restart").hidden=true;$("restartHint").hidden=true;return;}
 const questions=Object.values(m.questions), span=m.duration*1000+GAP, elapsed=now()-m.startedAt;
 const index=Math.max(0,Math.floor(elapsed/span)), done=index>=questions.length;
 $("restart").hidden=!done||current.host!==uid;
 $("restartHint").hidden=!done||current.host===uid;
 if(done)maybeSave(m);
 $("rankSaveHint").textContent=done?(m.id?(Object.keys(m.roster||{}).length<2?"Träningsmatch – ingen ranking.":records[room]?.[m.id]?"Matchresultat registrerat.":"Sparar rankingresultat…"):"Match utan ranking."):"";
 const phase=elapsed<0?"waiting":done?"done":elapsed-index*span>=m.duration*1000?"reveal":"answer";
 const first=firstQuestion(current.players?.[uid],m), waitingForQuestion=!done&&index<first;
 const q=questions[index], my=current.answers?.[index]?.[uid], selected=pending.get(index)?.choice ?? my?.choice;
 const remaining=phase==="waiting"?-elapsed:phase==="answer"?m.duration*1000-(elapsed-index*span):0;
 $("progress").textContent=done?"Duellen avslutad!":phase==="waiting"?"Matchen börjar strax":("Fråga "+(index+1)+" av "+questions.length);
 $("clock").textContent=phase==="waiting"?"Start om "+Math.ceil(remaining/1000)+" s":phase==="answer"?Math.ceil(remaining/1000)+" s kvar":phase==="reveal"?"Rätt svar":"";
 $("timerBar").style.width=(phase==="answer"?Math.max(0,remaining/(m.duration*1000)*100):phase==="waiting"?100:0)+"%";
 const key=[room,m.startedAt,index,phase,waitingForQuestion,selected,pending.has(index)].join(":");
 if(key!==lastKey){
 lastKey=key;$("options").replaceChildren();$("word").textContent=done?"Resultat":phase==="waiting"?"Gör dig redo!":q.word;
 $("prompt").hidden=done||phase==="waiting";
 if(q&&phase!=="waiting")q.options.forEach((option,i)=>{
 const b=document.createElement("button");b.textContent=String.fromCharCode(65+i)+". "+option;
 b.disabled=phase!=="answer"||waitingForQuestion;
 b.setAttribute("aria-pressed",String(selected===i));
 if(selected===i)b.classList.add("selected");
 if(phase==="reveal"&&i===q.correct)b.classList.add("correct");
 if(phase==="reveal"&&my?.choice===i&&i!==q.correct)b.classList.add("wrong");
 b.onclick=()=>answer(index,i);$("options").append(b);
 });
 $("feedback").textContent=waitingForQuestion?(first>=questions.length?"Sen anslutning – du kan spela nästa duell.":"Sen anslutning – du börjar på fråga "+(first+1)+"."):done?"":phase==="reveal"?("Rätt betydelse: "+q.options[q.correct]):pending.has(index)?"Sparar ditt val…":my?"Svar valt. Du kan ändra fram till tidsgränsen.":"";
 }
 const totals=Object.entries(current.players||{}).map(([id,p])=>{let score=0,right=0;questions.forEach((question,i)=>{
 if(i<firstQuestion(p,m))return;
 if(!done&&(i>index||i===index&&phase!=="reveal"))return;
 const a=current.answers?.[i]?.[id];if(!a)return;
 const ms=a.at-(m.startedAt+i*span);
 if(a.choice===question.correct&&ms>=0&&ms<=m.duration*1000){right++;score+=500+Math.round(500*(1-ms/(m.duration*1000)));}
 });return {id,name:p.name,score,right,first:firstQuestion(p,m)};}).concat(botTotals(m,index,phase,done)).sort((a,b)=>b.score-a.score);
 $("scoreTitle").textContent=done?"Slutresultat":"Poängställning";
 const scoreKey=JSON.stringify([room,totals]);if(scoreKey!==lastScoreKey){
 lastScoreKey=scoreKey;
 const leader=totals[0]?.score||0, second=totals[1]?.score||0;
 const colors=["#e6c58b","#77a9df","#b49ada","#70d6a0","#e59a9a","#65c8cd"];
 const rows=totals.map((p,i)=>{
 const li=document.createElement("li");li.className="score-row";
 const color=colors[Array.from(p.id).reduce((s,c)=>s+c.charCodeAt(0),0)%colors.length];
 const head=document.createElement("div");head.className="score-head";
 const name=document.createElement("strong");name.textContent=(i===0&&leader>0?"♛ ":"")+p.name+(p.id===uid?" (du)":"");
 const points=document.createElement("span");points.textContent=p.score.toLocaleString("sv-SE")+" p";
 head.append(name,points);
 const track=document.createElement("div");track.className="score-track";
 const fill=document.createElement("div");fill.className="score-fill";fill.style.width=(leader?p.score/leader*100:0)+"%";fill.style.backgroundColor=color;track.append(fill);
 const note=document.createElement("small");note.textContent=p.right+" rätt · "+(i===0?(totals.length<2?"Ensam spelare":leader===second?"Delad ledning":"Leder med "+(leader-second).toLocaleString("sv-SE")+" p"):p.score===leader?"Delad ledning": "−"+(leader-p.score).toLocaleString("sv-SE")+" p till ledaren");
 li.append(head,track,note);if(p.bot){const tag=document.createElement("small");tag.className="late-join";tag.textContent="DATORSPELARE · Ej rankinggrundande";li.append(tag);}if(p.first>0){const late=document.createElement("small");late.className="late-join";late.textContent="SEN ANSLUTNING · "+(p.first>=questions.length?"Spelar nästa duell":"Från fråga "+(p.first+1));li.append(late);}return li;
 });$("scores").replaceChildren(...rows);
 }
}
async function answer(index,choice){
 const m=current?.match;if(!m||!room||index<firstQuestion(current.players?.[uid],m))return;
 const elapsed=now()-m.startedAt-index*(m.duration*1000+GAP);if(elapsed<0||elapsed>=m.duration*1000)return;
 const previous=pending.get(index)?.choice ?? current.answers?.[index]?.[uid]?.choice;
 if(previous===choice)return;
 const token={choice}, activeRoom=room;pending.set(index,token);renderMatch();
 try{await set(ref(db,"rooms/"+activeRoom+"/answers/"+index+"/"+uid),{choice,at:serverTimestamp()});}
 catch(e){if(room===activeRoom&&pending.get(index)===token)status("Svaret kunde inte registreras: "+e.message);}
 finally{if(room===activeRoom&&pending.get(index)===token){pending.delete(index);renderMatch();}}
}
$("restart").onclick=async()=>{
 const m=current?.match,activeRoom=room;
 if(!activeRoom||!m||current.host!==uid||startBusy||now()<m.startedAt+Object.values(m.questions).length*(m.duration*1000+GAP))return;
 startBusy=true;$("restart").disabled=true;
 try{
 if(m.id&&!await saveResult())throw new Error("Matchresultatet måste sparas först.");
 await update(ref(db),{["rooms/"+activeRoom+"/match"]:null,["rooms/"+activeRoom+"/answers"]:null,["publicRooms/"+activeRoom+"/started"]:null});
 if(room===activeRoom)status("Redo för en ny duell! Värden väljer inställningar.");
 }catch(e){if(room===activeRoom)status("Kunde inte starta om: "+e.message);}
 finally{startBusy=false;$("restart").disabled=false;}
};
setInterval(renderMatch,200);
setInterval(renderRanking,30000);

try{await setPersistence(auth,browserLocalPersistence);await auth.authStateReady();uid=(auth.currentUser|| (await signInAnonymously(auth)).user).uid;profile=(await get(ref(db,"profiles/"+uid))).val();renderProfile();status(profile?"Redo att spela.":"Välj ditt spelarnamn.");onValue(ref(db,"rankedMatches"),s=>{records=s.val()||{};rankReady=true;rankError=false;renderRanking();},()=>{rankError=true;renderRanking();});onValue(ref(db,"profiles"),s=>{names=s.val()||{};renderRanking();});onValue(ref(db,"publicRooms"),snap=>{directory=snap.val()||{};directoryReady=true;renderDirectory();},()=>{directory={};directoryReady=false;renderDirectory();status("Rumslistan kräver de nya Firebase-reglerna.");});}catch(e){status("Anslutningen misslyckades: "+e.message);}
