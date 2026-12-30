import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {getFirestore, collection, addDoc, updateDoc, deleteDoc, doc,
  getDocs, onSnapshot, query, where, orderBy, writeBatch, setDoc} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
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

export const loginAdmin = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const logoutAdmin = () => signOut(auth);
export const watchAuth = (cb) => onAuthStateChanged(auth, cb);

const usersRef = collection(db, "users");
const reportsRef = collection(db, "reports");
const emergenciesRef = collection(db, "emergencies");

// ── USERS CRUD (SL. No. is auto-assigned by the UI based on database rows) ──
export const addUser = (data) => addDoc(usersRef, { role: "USER", ...data, createdAt: Date.now() });
export const updateUser = (id, data) => updateDoc(doc(db, "users", id), data);
export const deleteUser = (id) => deleteDoc(doc(db, "users", id));
export const watchUsers = (cb) =>
  onSnapshot(query(usersRef, orderBy("name")), (snap) =>
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );

export async function bulkImportUsers(rows) {
  const batch = writeBatch(db);
  for (const r of rows) {
    const name = String(r["Full Name"] || r.Name || r.name || "").trim();
    if (!name) continue; // skip blank rows
    const refDoc = doc(usersRef);
    batch.set(refDoc, {
      name,
      email: String(r.Email || r.email || "").trim().toLowerCase(),
      phone: String(r.Phone || r.phone || "").trim(),
      org: String(r.Organization || r.org || "").trim(),
      region: String(r.Region || r.Dzongkhag || r.region || "Thimphu").trim(),
      role: String(r.Role || r.role || "USER").toUpperCase() === "WARDEN" ? "WARDEN" : "USER",
      createdAt: Date.now(),
    });
  }
  await batch.commit();
}

// ── MEDIA UPLOAD ──
export async function uploadMedia(file) {
  if (!file) return null;
  try {
    const path = `reports/${Date.now()}_${file.name.replace(/\s+/g, "_")}`;
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, file);
    return { url: await getDownloadURL(storageRef), type: file.type, path };
  } catch (err) {
    console.warn("Media upload skipped (Storage not enabled):", err.message);
    return null;
  }
}

// ── REPORTS ──
export const submitReport = (data) => {
  if (!data.emergencyId || !data.userId) {
    throw new Error("Missing emergencyId or userId — cannot save report.");
  }
  const reportId = `${data.emergencyId}_${data.userId}`;
  return setDoc(
    doc(db, "reports", reportId),
    {
      ...data,
      updatedAt: Date.now(),
      createdAt: data.createdAt || Date.now()
    },
    { merge: true }
  );
};
export const watchReports = (cb) =>
  onSnapshot(query(reportsRef, orderBy("createdAt", "desc")), (snap) =>
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );

// ── EMERGENCIES CRUD + CASCADING DELETE ──
export const createEmergency = (data) => addDoc(emergenciesRef, { ...data, active: true, createdAt: Date.now() });
export const updateEmergency = (id, data) => updateDoc(doc(db, "emergencies", id), { ...data, updatedAt: Date.now() });
export const watchEmergencies = (cb) =>
  onSnapshot(query(emergenciesRef, orderBy("createdAt", "desc")), (snap) =>
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );

export async function deleteEmergencyWithReports(emergencyId) {
  const q = query(reportsRef, where("emergencyId", "==", emergencyId));
  const snap = await getDocs(q);
  const batch = writeBatch(db);
  for (const d of snap.docs) {
    const r = d.data();
    if (r.mediaPath) {
      deleteObject(ref(storage, r.mediaPath)).catch(() => {});
    }
    batch.delete(d.ref);
  }
  batch.delete(doc(db, "emergencies", emergencyId));
  await batch.commit();
}
export const updateUserRole = (id, data) => updateUser(id, data);

// Expose globals for inline HTML handlers (e.g. Enable Alerts button)
window.app = app;
window.db = db;
