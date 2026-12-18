// ===== STEP 2: PASTE YOUR FIREBASE SETTINGS HERE =====
// Firebase console > Project settings (gear icon) > Your apps > Web app > SDK setup and configuration > Config
// Replace the six "PASTE_HERE" values with your own. Keep the word "export".
// (These settings are not secret. Your security rules protect the data.)

export const firebaseConfig = {
  apiKey: "AIzaSyAd1-eNULA4ddt6...",
  authDomain: "lost-found-yourname.firebaseapp.com",
  projectId: "lost-found-yourname",
  storageBucket: "lost-found-yourname.firebasestorage.app",
  messagingSenderId: "590512174735",
  appId: "1:590512174735:web:65b6db80a9f4..."
};


// ===== STEP 6 (EXTRA): SWITCH ON AI PHOTO MATCHING =====
// Change false to true AFTER you add GEMINI_API_KEY in Vercel and redeploy.
export const AI_MATCHING = false;
