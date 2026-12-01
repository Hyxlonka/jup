import {
    CONFIG,
    SELECTORS,
    launchPersistentBrowser,
    loadPluDb,
    logLine,
    savePluDb,
    sendNotification
} from './lib.mjs';

const STORAGE_KEY = 'mein_plu_speicher';

async function syncLocalStorage(page, fileDb) {
    const merged = await page.evaluate(({ key, incoming }) => {
        let existing = {};
        try {
            existing = JSON.parse(localStorage.getItem(key) || '{}') || {};
        } catch {
            existing = {};
        }
        const combined = { ...incoming, ...existing };
        localStorage.setItem(key, JSON.stringify(combined));
        return combined;
    }, { key: STORAGE_KEY, incoming: fileDb });

    savePluDb(merged);
    return merged;
}

async function ensureDashboard(page) {
    if (await page.locator(SELECTORS.dashboardRoot).count() > 0) {
        return true;
    }

    const resDash = page.locator(SELECTORS.resultToDashboard);
    if (await resDash.count() > 0) {
        await resDash.first().click();
    } else {
        const abortBtn = page.locator(SELECTORS.abortBtn);
        if (await abortBtn.count() > 0) {
            await abortBtn.first().click();
            await page.waitForTimeout(400);
        }
        const logoLink = page.locator(SELECTORS.dashboardLogoLink);
        if (await logoLink.count() > 0) {
            await logoLink.first().click();
        } else {
            await page.goto(`${CONFIG.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
        }
    }

    await page.waitForSelector(SELECTORS.dashboardRoot, { timeout: 20000 });
    return true;
}

async function selectCategoryAndCount(page, { category = 'all' } = {}) {
    const selector = category === 'gold' ? SELECTORS.goldPluBadgeBtn : SELECTORS.allArticlesBtn;
    const catBtn = page.locator(selector).first();
    await catBtn.waitFor({ state: 'visible', timeout: 15000 });

    if (category === 'all') {
        const isDisabled = await catBtn.isDisabled().catch(() => false);
        const countAttr = await catBtn.getAttribute('data-test-count');
        if (isDisabled || countAttr === '0') {
            return { started: false, reason: 'nothing_to_do' };
        }
    }

    await catBtn.click();

    await page
        .locator(`${SELECTORS.allCountCard}, ${SELECTORS.pluInput}`)
        .first()
        .waitFor({ state: 'visible', timeout: 15000 });

    if (await page.locator(SELECTORS.allCountCard).count() > 0) {
        await page.locator(SELECTORS.allCountCard).first().click();
        await page.waitForSelector(SELECTORS.pluInput, { timeout: 15000 });
    }

    return { started: true };
}

async function readCardState(page) {
    return page.evaluate((sel) => {
        const resultEl = document.querySelector(sel.resultTitle);
        const dashEl = document.querySelector(sel.dashboardRoot);
        const inputEl = document.querySelector(sel.pluInput);
        const titleEl = document.querySelector(sel.stageTitle);
        const overlayEl = document.querySelector(sel.learnPluOverlay);
        const progressEl = document.querySelector(sel.progressInfo);
        const lightsEl = document.querySelector(sel.lightsWrapper);

        let learnPlu = null;
        if (titleEl) {
            const attr = (titleEl.getAttribute('data-test-plunumber') || '').trim();
            if (/^\d+$/.test(attr)) learnPlu = attr;
        }
        if (!learnPlu && overlayEl) {
            const txt = overlayEl.textContent.trim();
            if (/^\d+$/.test(txt)) learnPlu = txt;
        }

        return {
            hasResult: Boolean(resultEl),
            hasDashboard: Boolean(dashEl),
            hasInput: Boolean(inputEl),
            inputValue: inputEl ? inputEl.value : '',
            name: titleEl ? titleEl.textContent.trim() : '',
            learnPlu,
            progress: progressEl ? progressEl.textContent.trim() : '',
            lightsClass: lightsEl ? lightsEl.className : ''
        };
    }, SELECTORS);
}

async function completeRound(page, mode, pluDb) {
    let lastSig = '';
    let lastSubmitAt = 0;
    let missingSince = null;
    let steps = 0;
    let missingPluItems = [];

    while (true) {
        const state = await readCardState(page);

        if (state.hasResult || state.hasDashboard) {
            break;
        }

        if (!state.hasInput) {
            if (!missingSince) missingSince = Date.now();
            if (Date.now() - missingSince > 8000) {
                logLine(`[${mode}] Eingabefeld verschwunden -> Runde beendet.`);
                break;
            }
            await page.waitForTimeout(200);
            continue;
        }
        missingSince = null;

        const sig = `${state.progress}|${state.name}|${state.lightsClass}`;
        const now = Date.now();

        if (state.inputValue.trim() !== '' || (sig === lastSig && now - lastSubmitAt < 900)) {
            await page.waitForTimeout(150);
            continue;
        }

        if (!state.name) {
            await page.waitForTimeout(200);
            continue;
        }

        const nameClean = state.name.toLowerCase().trim();
        let plu = null;

        if (mode === 'learn') {
            plu = state.learnPlu || pluDb[nameClean] || null;
            if (plu) {
                pluDb[nameClean] = plu;
            }
        } else {
            plu = pluDb[nameClean] || null;
        }

        if (!plu) {
            if (!missingPluItems.includes(state.name)) {
                missingPluItems.push(state.name);
                logLine(`[${mode}] WARNUNG: Keine PLU im Speicher für "${state.name}" (${state.progress})`);
            }
            // Im Test-Modus darf es nicht endlos hängen: abbrechen statt Endlosschleife
            throw new Error(`Fehlende PLU im Speicher für "${state.name}"`);
        }

        const inputLoc = page.locator(SELECTORS.pluInput).first();
        await inputLoc.fill(plu);
        await inputLoc.press('Enter');

        // Fallback über Numpad-PLU-Button, falls Enter nicht direkt absendet
        await page.waitForTimeout(180);
        const stillSame = await inputLoc.inputValue().catch(() => '');
        if (stillSame === plu) {
            const pluBtn = page.locator(SELECTORS.numpadPluBtn).first();
            if (await pluBtn.count() > 0) {
                await pluBtn.click();
            }
        }

        steps += 1;
        lastSig = sig;
        lastSubmitAt = Date.now();
        await page.waitForTimeout(280);
    }

    if (mode === 'learn') {
        await page.evaluate(({ key, db }) => {
            localStorage.setItem(key, JSON.stringify(db));
        }, { key: STORAGE_KEY, db: pluDb });
        savePluDb(pluDb);
    }

    return { steps, missingPluItems };
}

async function readResultStats(page) {
    await page.waitForSelector(SELECTORS.resultTitle, { timeout: 15000 });
    return page.evaluate((sel) => {
        const readText = (s) => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() || '';
        return {
            correct: readText(sel.resultCorrect),
            wrong: readText(sel.resultWrong),
            knowledge: readText(sel.resultKnowledge),
            gold: readText(sel.resultGold)
        };
    }, SELECTORS);
}

async function run() {
    const headed = process.argv.includes('--headed');
    let pluDb = loadPluDb();
    const context = await launchPersistentBrowser({ headless: !headed });

    try {
        const page = context.pages()[0] || await context.newPage();
        logLine(`Öffne ${CONFIG.baseUrl}/dashboard ...`);
        await page.goto(`${CONFIG.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });

        try {
            await page.waitForSelector(SELECTORS.dashboardRoot, { timeout: 25000 });
        } catch {
            await page.screenshot({ path: CONFIG.errorScreenshot, fullPage: true }).catch(() => {});
            const msg = `Easy-PLU: Lidl-SSO Session abgelaufen (aktuell auf ${page.url()}). Bitte auf dem Pi einmal "npm run login" ausführen.`;
            logLine(msg);
            await sendNotification(msg);
            process.exitCode = 1;
            return;
        }

        pluDb = await syncLocalStorage(page, pluDb);
        logLine(`Datenbank geladen: ${Object.keys(pluDb).length} Artikel.`);

        // 1. PLU lernen
        logLine('Starte Schritt 1: PLU lernen...');
        await page.locator(SELECTORS.dashboardLearn).first().click();
        const learnStart = await selectCategoryAndCount(page, { category: 'all' });
        if (learnStart.started) {
            const learnRes = await completeRound(page, 'learn', pluDb);
            logLine(`Lernen abgeschlossen (${learnRes.steps} Eingaben). Gesamt in DB: ${Object.keys(pluDb).length} Artikel.`);
        } else {
            logLine('Lernen übersprungen (0 Artikel verfügbar).');
        }

        await ensureDashboard(page);

        // 2. PLU Test (standardmäßig 2x)
        const roundSummaries = [];
        logLine(`Starte Schritt 2: PLU Test (${CONFIG.testRounds} Durchläufe)...`);
        await page.locator(SELECTORS.dashboardTest).first().click();
        const testStart = await selectCategoryAndCount(page, { category: 'all' });

        if (testStart.started) {
            for (let round = 1; round <= CONFIG.testRounds; round++) {
                logLine(`Test-Durchlauf ${round}/${CONFIG.testRounds} läuft...`);
                await completeRound(page, 'test', pluDb);
                const stats = await readResultStats(page);
                const summary = `Runde ${round}: ${stats.correct}, ${stats.wrong} | ${stats.knowledge} | ${stats.gold}`;
                logLine(summary);
                roundSummaries.push(summary);

                if (round < CONFIG.testRounds) {
                    const nextBtn = page.locator(SELECTORS.resultNextRound).first();
                    await nextBtn.waitFor({ state: 'visible', timeout: 10000 });
                    await nextBtn.click();

                    // "Noch eine Runde" führt direkt zu Schritt 1 ("Alle außer GoldPLU")
                    const nextStart = await selectCategoryAndCount(page, { category: 'all' });
                    if (!nextStart.started) {
                        logLine(`Runde ${round + 1} übersprungen (0 Artikel verfügbar).`);
                        break;
                    }
                }
            }
        } else {
            logLine('Test übersprungen (0 Artikel verfügbar).');
        }

        // Optional: GoldPLUs mit testen, falls gewünscht
        if (CONFIG.includeGoldPlu) {
            await ensureDashboard(page);
            logLine('Starte optionalen GoldPLU-Test...');
            await page.locator(SELECTORS.dashboardTest).first().click();
            const goldStart = await selectCategoryAndCount(page, { category: 'gold' });
            if (goldStart.started) {
                await completeRound(page, 'test', pluDb);
                const goldStats = await readResultStats(page);
                const goldSummary = `GoldPLU: ${goldStats.correct}, ${goldStats.wrong} | ${goldStats.knowledge}`;
                logLine(goldSummary);
                roundSummaries.push(goldSummary);
            }
        }

        const finalMsg = roundSummaries.length > 0
            ? `Easy-PLU erledigt:\n${roundSummaries.join('\n')}`
            : 'Easy-PLU Lauf beendet (keine offenen Artikel).';
        await sendNotification(finalMsg);
    } catch (err) {
        const page = context.pages()[0];
        if (page) {
            await page.screenshot({ path: CONFIG.errorScreenshot, fullPage: true }).catch(() => {});
        }
        const errMsg = `Easy-PLU Fehler: ${err.message}`;
        logLine(errMsg);
        await sendNotification(errMsg);
        process.exitCode = 1;
    } finally {
        await context.close();
    }
}

run();
