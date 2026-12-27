# GymLog
Workouts, food and challenges in one place. Private, for friends and family.

Designed to be quick to use on **phones** and **iPads**. Once you've opened it with a signal, it opens and saves offline too.

---

## 🔗 **Live App**

### 👉 https://codewiththelma.github.io/GymLog/

## 📱 **Install as a Standalone App (Add to Home Screen)**  
mePlan+ is a PWA — meaning you can install it like a real app.

---

### **📱 iPhone / iPad (Safari)**  
1. Open the link above 
2. Tap the **Share** button  
3. Select **Add to Home Screen**  
4. Tap **Add**

➡️ The app will appear on your home screen and open without a browser.

---

### **🤖 Android (Chrome)**  
1. Open the link above  
2. Tap the **three dots**  
3. Choose **Install App** or **Add to Home Screen**  
4. Confirm

➡️ The app installs like a native Android app.


---

## 🛠 **Working on it**

There's no build step. In VS Code, install the **Live Server** extension, right-click `index.html` and choose **Open with Live Server**. Opening the file directly won't work.

- `app.js`: login check, saving workouts, challenges, profile. Starts everything else
- `nav.js`: moving between screens
- `home.js`, `train.js` (plans, ready-made workouts), `logger.js` (guided workout and list), `history.js` (calendar, lifts), `body.js` (weight, body fat, waist), `food.js`, `goals.js` (challenge goals and sharing)
- `workout.js`, `nutrition.js`, `dates.js`: the sums, with no screen code
- `savedmeals.js`: saved meals, added in one tap
- `foodweek.js`: weekly food averages, on the Food tab and in History
- `exercises.js`: exercise list, search, how-to screen. `ready.js`: the ready-made workouts
- `look.css`: colours, fonts and layout. Loaded last, so change the look here
- `sw.js`: keeps a copy on the phone for offline. **If you add a new file, add it to the list in here**
- `firestore.rules`: database rules. Paste into Firebase console → Firestore Database → Rules
- `data/exercises*.json`: from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (photos load from there too)
- `data/foods.json`: from the USDA Standard Reference database, release 28 (public domain)
- Packaged foods: [Open Food Facts](https://world.openfoodfacts.org) (ODbL)
- `fonts/`: Barlow, under the Open Font License
- `connector/`: lets Claude read and add to your GymLog. It runs on Cloudflare, separately from the app. See its own README
