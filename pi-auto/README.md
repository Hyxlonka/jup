# Easy-PLU Automatisierung (Raspberry Pi 4 + Kollegen-Bookmarklet)

## Teil 1: Kollegen-Skript (`easy.js`)

Die Datei [`../easy.js`](../easy.js) liegt direkt auf GitHub Pages unter:
`https://hyxlonka.github.io/jup/easy.js`

### Bookmarklet-Code für alle Handy-Browser (Firefox, iPhone Safari, Samsung Internet)
```js
javascript:(function(s){s.src='https://hyxlonka.github.io/jup/easy.js?t='+Date.now();document.head.appendChild(s)})(document.createElement('script'));void(0);
```

* **Warum `.js` statt `.txt`?** GitHub Pages liefert `.txt` als `text/plain` aus, was strengere Browser wie **Samsung Internet** blockieren.
* **Tipp für Samsung Internet:** Lesezeichen mit `javascript:...` starten dort oft nicht aus dem Lesezeichen-Menü, sondern wenn man in die **Adressleiste** den Namen des Lesezeichens eintippt und es aus den **Vorschlägen** antippt.
* **Neu in `easy.js`:**
  * Liest Artikelname (`.stage-title h1`), Lern-PLU (`data-test-plunumber` / `#execute-show-plu-overlayer`) und Input (`[data-testid="plu-number-input"]`) direkt aus der Seite – **kein `prompt()`-Anlernen nötig**, selbst in einem komplett frischen Browser.
  * Neuer Button **`🚀 Vollautomatik (Lernen + 2× Test)`** im ⚙️-Menü.

---

## Teil 2: Wöchentliche Vollautomatik auf dem Raspberry Pi 4 (Pi OS 64-bit)

### 1. System-Pakete installieren
Auf dem Raspberry Pi im Terminal:
```bash
sudo apt update
sudo apt install -y chromium nodejs npm
```
*(Prüfe mit `node -v`, dass Node >= 18 installiert ist. Falls älter, Node 20/22 LTS über NodeSource installieren.)*

### 2. Abhängigkeiten installieren
Den Ordner `pi-auto` auf den Pi kopieren (z. B. nach `~/easy-plu-auto`) und installieren:
```bash
cd ~/easy-plu-auto
npm install
```

### 3. Einmalig per Lidl-SSO einloggen
Am Pi (über Desktop/Monitor, VNC oder `ssh -X`) einmalig ausführen:
```bash
npm run login
```
Im geöffneten Chromium-Fenster über das Lidl-SSO anmelden. Sobald das Dashboard erscheint, speichert das Skript die Session in `browser-profile/` und schließt sich automatisch.

### 4. Testlauf starten
```bash
# Sichtbar zum Prüfen:
npm run start:headed

# Im Hintergrund (wie später per Cron):
npm start
```

### 5. Wöchentlichen Cronjob einrichten
```bash
crontab -e
```
Zum Beispiel jeden **Montag um 07:30 Uhr** ausführen:
```cron
30 7 * * 1 cd /home/pi/easy-plu-auto && /usr/bin/node run-plu.mjs >> /home/pi/easy-plu-auto/cron.log 2>&1
```
*(Pfad `/home/pi/...` und `which node` ggf. an deinen Benutzernamen anpassen.)*

### Optionale Einstellungen (Umgebungsvariablen)
* `INCLUDE_GOLD_PLU=1` – Testet nach den 2 Runden zusätzlich den GoldPLU-Bereich (`step1_gold_plu_badge`).
* `TEST_ROUNDS=2` – Anzahl der Test-Durchläufe (Standard: `2`).
* `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` oder `DISCORD_WEBHOOK_URL` – Sendet dir das Ergebnis (oder eine Warnung, falls das Lidl-SSO irgendwann abgelaufen ist) direkt aufs Handy.
