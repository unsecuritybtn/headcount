import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot, query, orderBy,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyC682G6lxNunqEupi9RqoJ-ja4OIbzzZkI",
  authDomain: "head-count-15560.firebaseapp.com",
  projectId: "head-count-15560",
  storageBucket: "head-count-15560.firebasestorage.app",
  messagingSenderId: "900206588141",
  appId: "1:900206588141:web:7e2f8ee24cf749facfdce4",
  measurementId: "G-LMWG6F4QEQ"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const reportsRef = collection(db, "reports");

export const submitReport = (data) =>
  addDoc(reportsRef, { ...data, createdAt: Date.now() });

export const watchReports = (callback) => {
  const q = query(reportsRef, orderBy("createdAt", "desc"));
  return onSnapshot(q, (snap) =>
    callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );
};
