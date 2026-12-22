import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
const config={apiKey:"AIzaSyA9_dxxzsKso-1WaEgCCClPI8RC-8HG6g8",authDomain:"lexikonduellen.firebaseapp.com",databaseURL:"https://lexikonduellen-default-rtdb.europe-west1.firebasedatabase.app",projectId:"lexikonduellen",storageBucket:"lexikonduellen.firebasestorage.app",messagingSenderId:"894487496807",appId:"1:894487496807:web:34f21798531356e3176cc2"};
const app=initializeApp(config);
export const auth=getAuth(app);
export const db=getDatabase(app);
