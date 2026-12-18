# Campus Lost and Found (desktop app)

A Lost and Found app with a live online database. Students report lost or found items, claim them, and the college office (admin) hands them over. It installs on Windows like a desktop app.

## What each file does

| File | What it is for | Simple example |
| --- | --- | --- |
| `index.html` | The **screen**: the form, the buttons, the list and the filters | Like the body of the app |
| `style.css` | The **look**: colours, sizes and layout | Blue header, orange CLAIMED badge |
| `app.js` | The **brain**: saves reports, shows the live list, claim, hand over, filters | When you click Save report, this file sends it to the database |
| `firebase-config.js` | The **address** of your own Firebase database | Each student pastes their own 6 values here |
| `firestore.rules` | The **security guard** of the database (copy it into Firebase > Rules) | Only admins can hand over or delete |
| `manifest.json` | Makes it **install like a desktop app**: name, icon, own window | The Install button in Chrome or Edge |
| `sw.js` | **Service worker**: needed for installing, and shows the last saved screen if there is no internet | |
| `icons/` | The **app icon** for the desktop, Start menu and taskbar | |
| `api/match.js` | Optional **AI photo matching** with Gemini. Runs on Vercel's server so the key stays secret | "85% match: blue bottle found in Library" |

## The parts inside app.js

| Part | What it does | Database word |
| --- | --- | --- |
| 1 | Connects to Firebase | Connect |
| 2 | Live list, newest first (`onSnapshot`) | Read + real-time |
| 3 | Saves a new report (`addDoc`) | Create |
| 4 | Claim, Not the owner, Hand over, Delete (`updateDoc`, `deleteDoc`) | Update + Delete |
| 5 | Filters and search | Query |
| 5b | "May match" list while typing | Search |
| 6 | AI matching (optional) | AI API |
| 6b | Admin sign-in with Google | Login + roles |
| 7 | Install button | Desktop app |

## How an item moves

open  ->  claimed (a student clicks "This is mine")  ->  returned (admin clicks "Hand over")

## Tools used (all free)

Firebase Firestore (database), Firebase Authentication (Google sign-in), GitHub (code), Vercel (hosting), Gemini (optional AI).
