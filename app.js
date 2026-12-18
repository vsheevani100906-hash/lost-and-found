// Campus Lost and Found: the app's brain.
// It talks to the Firestore database directly from the browser.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot, query, orderBy, limit,
  doc, getDoc, updateDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

const CATEGORIES = ["Wallet or bag", "Phone or electronics", "Keys", "ID card", "Bottle", "Books or stationery", "Clothing", "Other"];
const PLACES = ["Library", "Canteen", "Classroom block", "Computer lab", "Ground", "Parking", "Hostel", "Other"];

const $ = (id) => document.getElementById(id);
let allItems = [];      // every report from the database (kept up to date live)
let photoData = "";     // the small photo of the current report
let firstLoad = true;
let adminEmail = "";    // filled when a college office admin signs in

// ---------- 0. Fill the dropdowns ----------
for (const c of CATEGORIES) { $("category").add(new Option(c)); $("fCategory").add(new Option(c)); }
for (const p of PLACES) { $("place").add(new Option(p)); $("fPlace").add(new Option(p)); }
$("date").value = new Date().toISOString().slice(0, 10);

// ---------- 1. Connect to Firebase ----------
// Read your settings. If firebase-config.js has a typing mistake, show a clear message.
let firebaseConfig, AI_MATCHING;
try {
  ({ firebaseConfig, AI_MATCHING } = await import("./firebase-config.js"));
} catch (error) {
  showSetup("<b>firebase-config.js has a typing mistake</b>, so the app cannot start. Check that every value is inside \"quotes\", every line ends with a comma, and the file still starts with <b>export const firebaseConfig = {</b>.<br><small>" + safe(error.message) + "</small>");
  throw error;
}
if (!firebaseConfig || !firebaseConfig.projectId || firebaseConfig.projectId === "PASTE_HERE") {
  showSetup("Step 2 is not done yet: open <b>firebase-config.js</b> and paste your Firebase settings.");
  throw new Error("Firebase settings missing");
}
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const itemsRef = collection(db, "items");
const auth = getAuth(app);

// ---------- 2. READ: live list (real-time) ----------
// onSnapshot runs again by itself whenever ANYONE adds or changes a report.
const newestFirst = query(itemsRef, orderBy("createdAt", "desc"), limit(200));
onSnapshot(newestFirst, (snapshot) => {
  $("live").textContent = "● Live";
  $("live").className = "live on";
  const newIds = [];
  snapshot.docChanges().forEach((change) => {
    if (change.type === "added" && !firstLoad) newIds.push(change.doc.id);
  });
  allItems = snapshot.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
  showList(newIds);
  showRelated();
  firstLoad = false;
}, (error) => {
  $("live").textContent = "Offline";
  $("live").className = "live off";
  showSetup(explain(error));
});

// ---------- 3. CREATE: save a new report ----------
$("photo").addEventListener("change", async () => {
  const file = $("photo").files[0];
  photoData = file ? await shrinkPhoto(file) : "";
  $("preview").src = photoData;
  $("preview").hidden = !photoData;
});

$("itemForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const item = {
    title: $("title").value.trim(),
    type: document.querySelector("input[name=type]:checked").value,
    category: $("category").value,
    place: $("place").value,
    date: $("date").value,
    contact: $("contact").value.trim(),
    photo: photoData,
    aiDescription: ""
  };
  if (!item.title) return setMsg("Please type what the item is.", "error");

  $("saveBtn").disabled = true;
  $("matchBox").hidden = true;
  let matches = null;

  // Optional AI: describe the photo and look for matches BEFORE saving
  if (AI_MATCHING) {
    setMsg("AI is looking at the item and checking for matches...", "");
    try {
      const result = await askAI(item);
      item.aiDescription = result.description.slice(0, 300);
      matches = result.matches;
    } catch (e) {
      setMsg("AI did not work (" + e.message + "). Saving without AI...", "error");
    }
  }

  try {
    await addDoc(itemsRef, { ...item, status: "open", claimedBy: "", createdAt: serverTimestamp() });
    setMsg("Saved! Everyone can see it now.", "ok");
    $("itemForm").reset();
    $("date").value = new Date().toISOString().slice(0, 10);
    photoData = "";
    $("preview").hidden = true;
    categoryChosenByUser = false;
    showRelated();
    if (matches) showMatches(matches);
  } catch (error) {
    setMsg(explain(error), "error");
  }
  $("saveBtn").disabled = false;
});

// ---------- 4. UPDATE and DELETE ----------
// CLAIM: the owner says "This is mine" (or a finder says "I found this").
// The item becomes CLAIMED for everyone. They meet at the contact place, and the
// finder asks a secret detail (what is inside, a sticker, a scratch) before handing it over.
async function claimItem(it) {
  const question = it.type === "found"
    ? "This is yours? Type your name and class so the finder knows who will collect it.\n(e.g. Priya, BCA 2nd year A. No phone numbers.)"
    : "You found this? Type your name and class so the owner knows who has it.\n(e.g. Rahul, BCA 1st year B. No phone numbers.)";
  const name = (prompt(question) || "").trim();
  if (name.length < 2) return;
  try { await updateDoc(doc(db, "items", it.id), { status: "claimed", claimedBy: name.slice(0, 60) }); }
  catch (error) { alert(explain(error)); }
}

// The finder checked and it was NOT the real owner: make the item open again
async function rejectClaim(id) {
  if (!confirm("The details did not match? This makes the item open again for others to claim.")) return;
  try { await updateDoc(doc(db, "items", id), { status: "open", claimedBy: "" }); }
  catch (error) { alert(explain(error)); }
}

// HAND OVER (admin only): record who got the item, which admin gave it, and when
async function markReturned(it) {
  const name = (prompt("Handed over to (name and class). Check their ID card first.", it.claimedBy || "") || "").trim();
  if (name.length < 2) return;
  try {
    await updateDoc(doc(db, "items", it.id), {
      status: "returned",
      handedOverTo: name.slice(0, 60),
      handedOverBy: adminEmail,
      returnedAt: serverTimestamp()
    });
  } catch (error) { alert(explain(error)); }
}

async function removeItem(id) {
  if (!confirm("Delete this report for everyone?")) return;
  try { await deleteDoc(doc(db, "items", id)); }
  catch (error) { alert(explain(error)); }
}

// ---------- 5. FILTERS (category, place, lost/found, status, search) ----------
for (const id of ["fType", "fCategory", "fPlace", "fStatus"]) $(id).addEventListener("change", () => showList());
$("fSearch").addEventListener("input", () => showList());

function showList(newIds = []) {
  const type = $("fType").value, cat = $("fCategory").value, place = $("fPlace").value;
  const status = $("fStatus").value, words = $("fSearch").value.toLowerCase();

  const shown = allItems.filter((it) =>
    (!type || it.type === type) &&
    (!cat || it.category === cat) &&
    (!place || it.place === place) &&
    (!status || (status === "open" ? it.status !== "returned" : it.status === status)) &&
    (!words || (it.title + " " + it.aiDescription + " " + it.contact).toLowerCase().includes(words))
  );

  $("count").textContent = "(" + shown.length + ")";
  $("list").innerHTML = shown.length ? "" : '<p class="muted">No reports match these filters.</p>';
  for (const it of shown) $("list").append(makeCard(it, newIds.includes(it.id)));
}

function makeCard(it, isNew) {
  const card = document.createElement("div");
  card.className = "item" + (it.status === "returned" ? " returned" : "") + (isNew ? " flash" : "");
  card.id = "item-" + it.id;
  if (isNew) setTimeout(() => card.classList.remove("flash"), 3000);

  const picture = it.photo ? '<img src="' + it.photo + '" alt="">' : '<div class="noimg">No photo</div>';
  let badge = '<span class="badge ' + it.type + '">' + it.type.toUpperCase() + "</span>";
  if (it.status === "claimed") badge += '<span class="badge claimed">CLAIMED</span>';
  if (it.status === "returned") badge = '<span class="badge returned">RETURNED</span>';
  card.innerHTML = picture +
    '<div class="info">' + badge + "<b>" + safe(it.title) + "</b><br>" +
    '<span class="muted">' + safe(it.category) + " · " + safe(it.place) + " · " + safe(it.date) + "</span>" +
    (it.contact ? "<br>Contact: " + safe(it.contact) : "") +
    (it.aiDescription ? '<div class="ai">AI: ' + safe(it.aiDescription) + "</div>" : "") +
    (it.status === "claimed" ? '<div class="claim">' + (it.type === "found" ? "Claimed by: " : "Found by: ") + safe(it.claimedBy) +
      ". Go to the college office. The office asks a secret detail (what is inside, a sticker, a scratch) before handing it over.</div>" : "") +
    (it.status === "returned" && it.handedOverTo ? '<div class="claim done">Handed over to ' + safe(it.handedOverTo) +
      " by " + safe(it.handedOverBy) + (it.returnedAt ? " on " + it.returnedAt.toDate().toLocaleDateString() : "") + "</div>" : "") +
    '<div class="actions"></div></div>';

  const actions = card.querySelector(".actions");
  // Everyone: claim. Only admins: hand over, reject a claim, delete.
  if (it.status === "open") {
    addButton(actions, it.type === "found" ? "This is mine" : "I found this", "claimbtn", () => claimItem(it));
    if (AI_MATCHING) addButton(actions, "Find matches", "light", () => findMatchesFor(it));
  }
  if (adminEmail && it.status !== "returned") addButton(actions, "Hand over", "", () => markReturned(it));
  if (adminEmail && it.status === "claimed") addButton(actions, "Not the owner", "light", () => rejectClaim(it.id));
  if (adminEmail) addButton(actions, "Delete", "danger", () => removeItem(it.id));
  return card;
}

function addButton(parent, text, style, onClick) {
  const b = document.createElement("button");
  b.textContent = text;
  b.className = "small " + style;
  b.onclick = onClick;
  parent.append(b);
}

// ---------- 5b. RELATED ITEMS while typing (no AI needed) ----------
// Example: type "bottle" in a LOST report and see every FOUND bottle that is not returned yet.
const CATEGORY_WORDS = {
  "Bottle": ["bottle", "flask", "tumbler", "sipper"],
  "Keys": ["key", "keys", "keychain"],
  "ID card": ["id", "card", "badge", "lanyard"],
  "Phone or electronics": ["phone", "mobile", "charger", "earphone", "earphones", "earbuds", "headphone", "laptop", "calculator", "watch", "pendrive", "cable"],
  "Wallet or bag": ["wallet", "purse", "bag", "backpack", "pouch"],
  "Books or stationery": ["book", "notebook", "pen", "pencil", "record", "file", "diary"],
  "Clothing": ["shirt", "jacket", "hoodie", "sweater", "cap", "scarf", "umbrella", "shoe", "shoes"]
};
let categoryChosenByUser = false;
$("category").addEventListener("change", () => { categoryChosenByUser = true; showRelated(); });
$("place").addEventListener("change", showRelated);
$("title").addEventListener("input", () => { guessCategory(); showRelated(); });
document.querySelectorAll("input[name=type]").forEach((r) => r.addEventListener("change", showRelated));

function wordsOf(text) {
  return String(text || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
}

// Pick the category automatically from the words typed (until the user picks one)
function guessCategory() {
  if (categoryChosenByUser) return;
  const words = wordsOf($("title").value);
  for (const [category, list] of Object.entries(CATEGORY_WORDS)) {
    if (words.some((w) => list.includes(w))) { $("category").value = category; return; }
  }
}

function showRelated() {
  const title = $("title").value.trim();
  if (title.length < 3 && !categoryChosenByUser) { $("relatedBox").hidden = true; return; }

  const type = document.querySelector("input[name=type]:checked").value;
  const opposite = type === "lost" ? "found" : "lost";
  const myWords = wordsOf(title);

  const scored = allItems
    .filter((it) => it.type === opposite && it.status === "open")
    .map((it) => {
      const theirWords = wordsOf(it.title + " " + it.aiDescription);
      let score = 0;
      if (it.category === $("category").value) score += 2;
      score += 2 * myWords.filter((w) => theirWords.includes(w)).length;
      if (it.place === $("place").value) score += 1;
      return { it, score };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  $("relatedBox").hidden = false;
  $("relatedTitle").textContent = (type === "lost" ? "Found items" : "Lost reports") + " that may match (" + scored.length + ")";
  $("relatedList").innerHTML = scored.length ? "" : '<p class="muted">Nothing similar has been reported yet.</p>';
  for (const { it } of scored) {
    const box = document.createElement("div");
    box.className = "match related";
    box.innerHTML = (it.photo ? '<img src="' + it.photo + '" alt="">' : "") +
      "<div><b>" + safe(it.title) + "</b><br><span class=\"muted\">" + it.type + " at " + safe(it.place) + " on " + safe(it.date) +
      (it.contact ? " · " + safe(it.contact) : "") + "</span></div>";
    box.onclick = () => goToItem(it.id);
    $("relatedList").append(box);
  }
}

// Clear the filters and jump to one report in the list
function goToItem(id) {
  $("fStatus").value = ""; $("fType").value = ""; $("fCategory").value = ""; $("fPlace").value = ""; $("fSearch").value = "";
  showList();
  const card = $("item-" + id);
  if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("flash"); setTimeout(() => card.classList.remove("flash"), 2000); }
}

// ---------- 6. AI MATCHING (ready code: switch on in firebase-config.js) ----------
async function askAI(item, skipId) {
  const opposite = item.type === "lost" ? "found" : "lost";
  const candidates = allItems
    .filter((it) => it.type === opposite && it.status === "open" && it.id !== skipId)
    .slice(0, 10)
    .map((it) => ({
      id: it.id, title: it.title, category: it.category, place: it.place, date: it.date,
      description: it.aiDescription, photo: it.photo ? it.photo.split(",")[1] : ""
    }));

  const reply = await fetch("/api/match", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      item: { type: item.type, title: item.title, category: item.category, place: item.place,
              date: item.date, photo: item.photo ? item.photo.split(",")[1] : "" },
      candidates
    })
  });
  if (reply.status === 404) throw new Error("api/match.js is missing on Vercel");
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(data.error || "error " + reply.status);
  return data;
}

async function findMatchesFor(it) {
  $("matchBox").hidden = false;
  $("matchList").innerHTML = '<p class="muted">AI is checking matches for "' + safe(it.title) + '"...</p>';
  $("matchBox").scrollIntoView({ behavior: "smooth" });
  try { showMatches((await askAI(it, it.id)).matches); }
  catch (e) { $("matchList").innerHTML = '<p class="msg error">AI did not work: ' + safe(e.message) + "</p>"; }
}

function showMatches(matches) {
  $("matchBox").hidden = false;
  $("matchList").innerHTML = matches.length ? "" : '<p class="muted">No likely matches yet. The AI will check again when you click "Find matches" later.</p>';
  for (const m of matches) {
    const it = allItems.find((x) => x.id === m.id);
    if (!it) continue;
    const box = document.createElement("div");
    box.className = "match";
    box.innerHTML = "<b>" + m.score + "% match:</b> " + safe(it.title) + " (" + it.type + " at " + safe(it.place) + ")<br>" +
      '<span class="muted">' + safe(m.reason) + "</span>";
    box.onclick = () => goToItem(it.id);
    $("matchList").append(box);
  }
}

// ---------- 6b. ADMIN SIGN-IN (college office) ----------
// Admins sign in with Google. The app checks for their email in the "admins" collection.
// The security rules check the same list, so nobody else can hand over or delete.
$("adminBtn").addEventListener("click", async () => {
  if (auth.currentUser) return signOut(auth);
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (error) { alert(error.code === "auth/unauthorized-domain"
    ? "Add your Vercel address in Firebase > Authentication > Settings > Authorized domains."
    : error.code === "auth/operation-not-allowed" || error.code === "auth/configuration-not-found"
    ? "Turn on Google sign-in in Firebase > Authentication > Sign-in method."
    : "Sign-in did not work: " + error.code); }
});

onAuthStateChanged(auth, async (user) => {
  adminEmail = "";
  if (user) {
    const adminDoc = await getDoc(doc(db, "admins", user.email)).catch(() => null);
    if (adminDoc && adminDoc.exists()) adminEmail = user.email;
  }
  $("adminBtn").textContent = user ? "Sign out" : "Admin sign in";
  $("adminInfo").textContent = !user ? "" : adminEmail ? "Admin: " + user.email : user.email + " is not an admin";
  showList();
});

// ---------- 7. DESKTOP APP (install button) ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  $("installBtn").hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
});

// ---------- Helpers ----------
// Make the photo small (max 400 px) so it fits inside the database for free
function shrinkPhoto(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 400 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL("image/jpeg", 0.6));
    };
    img.onerror = () => { setMsg("That file is not a photo. Please choose a JPG or PNG.", "error"); resolve(""); };
    img.src = URL.createObjectURL(file);
  });
}

// Turn database errors into simple messages
function explain(error) {
  if (error.code === "permission-denied") return "The database said no (permission denied). Check your security rules (Step 4), or the rules' 30-day test mode has ended.";
  if (error.code === "failed-precondition" || error.code === "not-found") return "Database not found. Did you click 'Create database' in Firestore (Step 1)?";
  if (error.code === "unavailable") return "No internet connection. Changes will be sent when you are back online.";
  return "Database error: " + (error.message || error);
}

function setMsg(text, kind) { $("formMsg").textContent = text; $("formMsg").className = "msg " + kind; }
function showSetup(html) { $("setupMsg").innerHTML = html; $("setupMsg").hidden = false; }
function safe(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
