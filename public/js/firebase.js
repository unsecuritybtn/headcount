import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, addDoc, setDoc, updateDoc, deleteDoc, doc,
  getDocs, onSnapshot, query, where, orderBy, writeBatch,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getStorage, ref, uploadBytes, getDownloadURL, deleteObject,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";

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
export const auth = getAuth(app);
export const db = getFirestore(app);
const storage = getStorage(app);

// Auth helpers
export const loginAdmin = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const logoutAdmin = () => signOut(auth);
export const watchAuth = (cb) => onAuthStateChanged(auth, cb);

// Collections
const usersRef = collection(db, "users");
const reportsRef = collection(db, "reports");
const emergenciesRef = collection(db, "emergencies");

// ── USERS (Excel bulk upload + manual add + Warden assignment) ──
export const addUser = (data) => addDoc(usersRef, { role: "USER", ...data, createdAt: Date.now() });
export const updateUserRole = (id, data) => updateDoc(doc(db, "users", id), data);
export const deleteUser = (id) => deleteDoc(doc(db, "users", id));
export const watchUsers = (cb) =>
  onSnapshot(query(usersRef, orderBy("name")), (snap) =>
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );

export async function bulkImportUsers(rows) {
  const batch = writeBatch(db);
  for (const r of rows) {
    const ref = doc(usersRef);
    batch.set(ref, {
      name: String(r.Name || r.name || "").trim(),
      org: String(r.Organization || r.org || "").trim(),
      region: String(r.Region || r.region || r.Dzongkhag || "Thimphu").trim(),
      email: String(r.Email || r.email || "").trim().toLowerCase(),
      role: String(r.Role || r.role || "USER").toUpperCase() === "WARDEN" ? "WARDEN" : "USER",
      wardenEmail: String(r.WardenEmail || r.wardenEmail || "").trim().toLowerCase(),
      createdAt: Date.now(),
    });
  }
  await batch.commit();
}

// ── MEDIA UPLOAD ──
export async function uploadMedia(file) {
  if (!file) return null;
  const path = `reports/${Date.now()}_${file.name.replace(/\s+/g, "_")}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file);
  return { url: await getDownloadURL(storageRef), type: file.type, path };
}

// ── REPORTS ──
export const submitReport = (data) => addDoc(reportsRef, { ...data, createdAt: Date.now() });
export const watchReports = (cb) =>
  onSnapshot(query(reportsRef, orderBy("createdAt", "desc")), (snap) =>
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );

// ── EMERGENCIES (CRUD + Cascading Delete of all reports & media) ──
export const createEmergency = (data) => addDoc(emergenciesRef, { ...data, active: true, createdAt: Date.now() });
export const updateEmergency = (id, data) => updateDoc(doc(db, "emergencies", id), { ...data, updatedAt: Date.now() });
export const watchEmergencies = (cb) =>
  onSnapshot(query(emergenciesRef, orderBy("createdAt", "desc")), (snap) =>
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );

export async function deleteEmergencyWithReports(emergencyId) {
  // 1. Find all reports linked to this emergency
  const q = query(reportsRef, where("emergencyId", "==", emergencyId));
  const snap = await getDocs(q);

  // 2. Delete uploaded images/videos from Storage + Firestore report docs
  const batch = writeBatch(db);
  for (const d of snap.docs) {
    const r = d.data();
    if (r.mediaPath) {
      deleteObject(ref(storage, r.mediaPath)).catch(() => {});
    }
    batch.delete(d.ref);
  }
  // 3. Delete the emergency itself
  batch.delete(doc(db, "emergencies", emergencyId));
  await batch.commit();
}
