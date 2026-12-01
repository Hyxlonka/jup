// ==UserScript==
// @name         Easy-PLU AutoFill & Vollautomatik (v15.0)
// @namespace    http://tampermonkey.net/
// @version      15.0.0
// @description  Direkte DOM-Erkennung für easy-plu.knowledge-hero.com inkl. 1-Klick-Vollautomatik (Lernen + 2x Test).
// @author       User
// @match        https://*.knowledge-hero.com/*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const STORAGE_KEYS = {
        pluMap: 'mein_plu_speicher',
        namePaths: 'mein_name_pfad_index',
        pluPaths: 'mein_plu_pfad_index'
    };

    const SELECTORS = {
        dashboardRoot: '[data-testid="dashboard"]',
        dashboardLearn: '#dashboard_category_learning, [data-testid="dashboard_category_learning"]',
        dashboardTest: '#dashboard_category_knowledge_level, [data-testid="dashboard_category_knowledge_level"]',
        dashboardLogoLink: 'a[href="/dashboard"]',
        allArticlesBtn: '#execute-all-articles, [data-testid="execute-all-articles"]',
        allCountCard: '.learn-mode-step2-all-products-groups-card, [data-rybbit-prop-choice="all"]',
        stageTitle: '.stage-title h1',
        learnPluOverlay: '#execute-show-plu-overlayer span',
        pluInput: 'input[data-testid="plu-number-input"]',
        numpadPluBtn: '[data-testid="numpad_plu"]',
        progressInfo: '.progress-info',
        lightsWrapper: '#executions-number-wrapper',
        abortBtn: '#learning-execution-abort-learning-mode',
        resultTitle: '[data-testid="test_result_page_title"]',
        resultCorrect: '[data-testid="test_result_page_correct_count"]',
        resultWrong: '[data-testid="test_result_page_wrong_count"]',
        resultKnowledge: '[data-testid="test_stat_card_knowledge"]',
        resultGold: '[data-testid="test_stat_card_goldplu"]',
        resultToDashboard: '[data-testid="test_result_goto_dashboard_button"]',
        resultNextRound: '[data-testid="test_result_goto_next_round_button"]'
    };

    let stopRequested = false;
    let isBusy = false;

    function hohleDaten(key) {
        try {
            const d = localStorage.getItem(key);
            return d ? JSON.parse(d) : null;
        } catch (e) {
            return null;
        }
    }

    function speichereDaten(key, val) {
        try {
            localStorage.setItem(key, JSON.stringify(val));
        } catch (e) {
            console.error('Fehler beim Speichern:', e);
        }
    }

    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function zeigeStatus(msg) {
        let statusEl = document.getElementById('plu-status-msg');
        if (!statusEl) {
            statusEl = document.createElement('div');
            statusEl.id = 'plu-status-msg';
            statusEl.style.marginBottom = '6px';
            statusEl.style.background = 'rgba(25, 25, 25, 0.92)';
            statusEl.style.color = '#e0e0e0';
            statusEl.style.padding = '6px 10px';
            statusEl.style.borderRadius = '6px';
            statusEl.style.fontSize = '11px';
            statusEl.style.textAlign = 'right';
            statusEl.style.maxWidth = '280px';
            statusEl.style.backdropFilter = 'blur(4px)';
            statusEl.style.border = '1px solid rgba(255,255,255,0.08)';
            statusEl.style.boxShadow = '0px 2px 6px rgba(0,0,0,0.25)';

            const container = document.getElementById('plu-menu-container');
            if (container) {
                container.insertBefore(statusEl, container.firstChild);
            }
        }
        if (statusEl) statusEl.innerText = msg;
    }

    function sammleAlleTextKnoten(root = document.body) {
        let knoten = [];
        const elemente = Array.from(root.querySelectorAll('*'));

        for (const el of elemente) {
            const tag = el.tagName.toLowerCase();
            if (['script', 'style', 'footer', 'header', 'svg', 'button', 'input', 'nav'].includes(tag)) continue;

            if (tag === 'img') {
                const alt = el.getAttribute('alt');
                const title = el.getAttribute('title');
                const src = el.getAttribute('src');

                if (alt) knoten.push({ el, text: alt.trim(), type: 'alt' });
                if (title) knoten.push({ el, type: 'title', text: title.trim() });
                if (src && src.includes('/')) {
                    const datei = src.split('/').pop().split('.')[0].replace(/[-_]/g, ' ');
                    knoten.push({ el, text: datei.trim(), type: 'src' });
                }
            }

            if (el.children.length === 0) {
                const txt = (el.innerText || el.textContent || '').trim();
                if (txt.length > 0) {
                    knoten.push({ el, text: txt, type: 'text' });
                }
            }

            if (el.shadowRoot) {
                knoten = knoten.concat(sammleAlleTextKnoten(el.shadowRoot));
            }
        }
        return knoten;
    }

    function findeInput(root = document.body) {
        const direct = document.querySelector(SELECTORS.pluInput);
        if (direct) return direct;

        const el = root.querySelector('input');
        if (el) return el;

        for (const child of root.querySelectorAll('*')) {
            if (child.shadowRoot) {
                const res = findeInput(child.shadowRoot);
                if (res) return res;
            }
        }
        return null;
    }

    function leseProduktName() {
        const stageH1 = document.querySelector(SELECTORS.stageTitle);
        if (stageH1 && stageH1.textContent.trim()) {
            return stageH1.textContent.trim();
        }
        return null;
    }

    function leseLernPlu() {
        const stageH1 = document.querySelector('.stage-title h1[data-test-plunumber]');
        if (stageH1) {
            const attr = (stageH1.getAttribute('data-test-plunumber') || '').trim();
            if (/^\d+$/.test(attr)) return attr;
        }
        const overlaySpan = document.querySelector(SELECTORS.learnPluOverlay);
        if (overlaySpan) {
            const txt = overlaySpan.textContent.trim();
            if (/^\d+$/.test(txt)) return txt;
        }
        return null;
    }

    function erkenneModus() {
        if (document.querySelector(SELECTORS.resultTitle)) return 'result';
        if (document.querySelector(SELECTORS.dashboardRoot)) return 'dashboard';
        if (document.querySelector(SELECTORS.allArticlesBtn)) return 'step1';
        if (document.querySelector(SELECTORS.allCountCard)) return 'step2';
        if (document.querySelector(SELECTORS.pluInput)) {
            const heading = document.querySelector('h1');
            const headingTxt = heading ? heading.textContent.toLowerCase() : '';
            if (headingTxt.includes('test') || document.querySelector('[data-test="execution-timer"]')) {
                return 'test';
            }
            return 'learn';
        }
        return 'unknown';
    }

    function trageEinUndSende(plu) {
        const inputFeld = findeInput();
        if (!inputFeld) return false;

        inputFeld.focus();
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        nativeSetter.call(inputFeld, plu);
        inputFeld.dispatchEvent(new Event('input', { bubbles: true }));
        inputFeld.dispatchEvent(new Event('change', { bubbles: true }));

        setTimeout(() => {
            ['keydown', 'keypress', 'keyup'].forEach(type => {
                inputFeld.dispatchEvent(new KeyboardEvent(type, {
                    key: 'Enter',
                    keyCode: 13,
                    code: 'Enter',
                    bubbles: true,
                    cancelable: true
                }));
            });

            // Fallback: falls Enter auf bestimmten Mobil-Browsern das Vue-Numpad nicht triggert
            setTimeout(() => {
                if (inputFeld.isConnected && inputFeld.value === plu) {
                    const pluBtn = document.querySelector(SELECTORS.numpadPluBtn);
                    if (pluBtn) pluBtn.click();
                }
            }, 140);
        }, 50);

        return true;
    }

    function fuehrePluFillAus(isAuto = false) {
        try {
            const gespeichertePlus = hohleDaten(STORAGE_KEYS.pluMap) || {};
            let gefundenerName = leseProduktName();
            let zielPlu = leseLernPlu();

            // Fallback auf Legacy-Pfadsuche (für ältere/andere Seiten)
            const gelernteNamenPfade = hohleDaten(STORAGE_KEYS.namePaths) || [];
            const gelerntePluPfade = hohleDaten(STORAGE_KEYS.pluPaths) || [];
            let alleKnoten = null;

            if (!gefundenerName) {
                alleKnoten = sammleAlleTextKnoten();
                for (const pfad of gelernteNamenPfade) {
                    for (const k of alleKnoten) {
                        if (k.text.toLowerCase() === pfad.sampleText?.toLowerCase() ||
                            (k.type === pfad.type && k.el.className && k.el.className === pfad.className)) {
                            gefundenerName = k.text;
                            break;
                        }
                    }
                    if (gefundenerName) break;
                }
                if (!gefundenerName) {
                    for (const k of alleKnoten) {
                        const txtClean = k.text.toLowerCase().trim();
                        if (gespeichertePlus[txtClean]) {
                            gefundenerName = k.text;
                            break;
                        }
                    }
                }
            }

            if (!gefundenerName) {
                if (isAuto) return false;
                const manuellerName = prompt('[Lernen] Produktname nicht erkannt. Wie heißt das Produkt?');
                if (!manuellerName) return false;
                gefundenerName = manuellerName.trim();
            }

            const nameClean = gefundenerName.toLowerCase().trim();

            if (!zielPlu && gespeichertePlus[nameClean]) {
                zielPlu = gespeichertePlus[nameClean];
            }

            if (!zielPlu) {
                if (!alleKnoten) alleKnoten = sammleAlleTextKnoten();
                for (const pfad of gelerntePluPfade) {
                    for (const k of alleKnoten) {
                        if (k.type === pfad.type && k.el.className === pfad.className) {
                            const m = k.text.match(/\b\d{2,4}\b/);
                            if (m) {
                                zielPlu = m[0];
                                break;
                            }
                        }
                    }
                    if (zielPlu) break;
                }
            }

            if (!zielPlu) {
                if (isAuto) return false;
                const neuePlu = prompt(`Produkt "${gefundenerName}" erkannt.\nBitte PLU-Nummer eingeben:`);
                if (!neuePlu) return false;
                zielPlu = neuePlu.trim();
            }

            gespeichertePlus[nameClean] = zielPlu;
            speichereDaten(STORAGE_KEYS.pluMap, gespeichertePlus);
            zeigeStatus(`Gelernt: ${gefundenerName} → ${zielPlu}`);

            return trageEinUndSende(zielPlu);
        } catch (err) {
            console.error('Lern-Fehler:', err);
            return false;
        }
    }

    function fuehreTestFillAus(isAuto = false) {
        try {
            const gespeichertePlus = hohleDaten(STORAGE_KEYS.pluMap) || {};
            let gefundenerName = leseProduktName();

            if (!gefundenerName) {
                const alleKnoten = sammleAlleTextKnoten();
                for (const k of alleKnoten) {
                    const txtClean = k.text.toLowerCase().trim();
                    if (gespeichertePlus[txtClean]) {
                        gefundenerName = k.text;
                        break;
                    }
                }
            }

            if (!gefundenerName) {
                if (isAuto) return false;
                const manuellerName = prompt('[Test-Modus] Artikel nicht erkannt. Welcher Artikel ist das?');
                if (!manuellerName) return false;
                gefundenerName = manuellerName.trim();
            }

            const nameClean = gefundenerName.toLowerCase().trim();
            let zielPlu = gespeichertePlus[nameClean] || null;

            if (!zielPlu) {
                if (isAuto) {
                    zeigeStatus(`Fehlt im Speicher: ${gefundenerName}`);
                    return 'missing_plu';
                }
                const neuePlu = prompt(`[Test-Modus] Keine PLU für "${gefundenerName}" gefunden.\nBitte PLU-Nummer eingeben (wird gespeichert):`);
                if (!neuePlu) return false;
                zielPlu = neuePlu.trim();
                gespeichertePlus[nameClean] = zielPlu;
                speichereDaten(STORAGE_KEYS.pluMap, gespeichertePlus);
                zeigeStatus(`Neu gespeichert: ${gefundenerName} → ${zielPlu}`);
            } else {
                zeigeStatus(`[Test] ${gefundenerName} → ${zielPlu}`);
            }

            return trageEinUndSende(zielPlu);
        } catch (err) {
            console.error('Test-Fehler:', err);
            return false;
        }
    }

    async function waitForSelector(selector, timeoutMs = 15000) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            if (stopRequested) return null;
            const el = document.querySelector(selector);
            if (el) return el;
            await sleep(150);
        }
        return null;
    }

    async function waitForAnySelector(selectors, timeoutMs = 15000) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            if (stopRequested) return null;
            for (const sel of selectors) {
                const el = document.querySelector(sel);
                if (el) return { selector: sel, el };
            }
            await sleep(150);
        }
        return null;
    }

    function getStepSignature() {
        const progress = document.querySelector(SELECTORS.progressInfo)?.textContent.trim() || '';
        const name = leseProduktName() || '';
        const lights = document.querySelector(SELECTORS.lightsWrapper)?.className || '';
        return `${progress}|${name}|${lights}`;
    }

    async function runAutoRound(mode) {
        let missingWaitSince = null;
        let lastSig = '';
        let lastSubmitAt = 0;

        while (!stopRequested) {
            if (document.querySelector(SELECTORS.resultTitle) ||
                document.querySelector(SELECTORS.dashboardRoot)) {
                return { ok: true, reason: 'finished' };
            }

            const inputFeld = findeInput();
            if (!inputFeld) {
                if (!missingWaitSince) missingWaitSince = Date.now();
                if (Date.now() - missingWaitSince > 6000) {
                    return { ok: true, reason: 'no_input_timeout' };
                }
                await sleep(200);
                continue;
            }
            missingWaitSince = null;

            const sig = getStepSignature();
            const inputEmpty = inputFeld.value.trim() === '';
            const now = Date.now();

            if (!inputEmpty || (sig === lastSig && now - lastSubmitAt < 900)) {
                await sleep(150);
                continue;
            }

            const res = mode === 'learn' ? fuehrePluFillAus(true) : fuehreTestFillAus(true);
            if (res === 'missing_plu') {
                return { ok: false, reason: 'missing_plu' };
            }
            if (res === true) {
                lastSig = sig;
                lastSubmitAt = Date.now();
                await sleep(320);
            } else {
                await sleep(250);
            }
        }

        return { ok: false, reason: 'stopped' };
    }

    async function geheZumDashboard() {
        if (document.querySelector(SELECTORS.dashboardRoot)) return true;

        const resDash = document.querySelector(SELECTORS.resultToDashboard);
        if (resDash) {
            resDash.click();
        } else {
            const abortBtn = document.querySelector(SELECTORS.abortBtn);
            if (abortBtn) {
                abortBtn.click();
                await sleep(400);
            }
            const logoLink = document.querySelector(SELECTORS.dashboardLogoLink);
            if (logoLink) logoLink.click();
        }

        return Boolean(await waitForSelector(SELECTORS.dashboardRoot, 12000));
    }

    async function waehleAlleUndStarte() {
        const allBtn = await waitForSelector(SELECTORS.allArticlesBtn, 12000);
        if (!allBtn) return { started: false, reason: 'no_step1_btn' };
        if (allBtn.disabled || allBtn.getAttribute('data-test-count') === '0') {
            return { started: false, reason: 'disabled_or_zero' };
        }

        allBtn.click();

        const next = await waitForAnySelector([SELECTORS.allCountCard, SELECTORS.pluInput], 12000);
        if (!next) return { started: false, reason: 'no_step2' };

        if (next.selector === SELECTORS.allCountCard) {
            next.el.click();
            const inputReady = await waitForSelector(SELECTORS.pluInput, 12000);
            return { started: Boolean(inputReady), reason: inputReady ? 'ok' : 'no_input' };
        }
        return { started: true, reason: 'ok' };
    }

    function leseTestErgebnis() {
        const correct = document.querySelector(SELECTORS.resultCorrect)?.textContent.trim() || '?';
        const wrong = document.querySelector(SELECTORS.resultWrong)?.textContent.trim() || '?';
        const knowledge = document.querySelector(SELECTORS.resultKnowledge)?.textContent.trim() || '';
        return { correct, wrong, knowledge };
    }

    async function starteVollautomatik(buttonEl) {
        if (isBusy) {
            stopRequested = true;
            zeigeStatus('Stopp angefordert...');
            return;
        }

        isBusy = true;
        stopRequested = false;
        const originalLabel = buttonEl.innerText;
        buttonEl.innerText = '⏸️ Vollautomatik stoppen';

        try {
            // 1. Zum Dashboard & PLU-Lernen starten
            zeigeStatus('1/3: Starte PLU-Lernen...');
            const onDash = await geheZumDashboard();
            if (!onDash) {
                zeigeStatus('Dashboard nicht gefunden (bitte einloggen).');
                return;
            }

            const learnTile = await waitForSelector(SELECTORS.dashboardLearn, 8000);
            if (!learnTile) {
                zeigeStatus('Lernen-Button auf Dashboard nicht gefunden.');
                return;
            }
            learnTile.click();

            const learnStep = await waehleAlleUndStarte();
            if (learnStep.started) {
                const learnRes = await runAutoRound('learn');
                if (!learnRes.ok) {
                    zeigeStatus(`Lernen gestoppt (${learnRes.reason}).`);
                    return;
                }
            } else if (learnStep.reason !== 'disabled_or_zero') {
                zeigeStatus(`Lernen konnte nicht gestartet werden (${learnStep.reason}).`);
                return;
            }

            if (stopRequested) return;

            // 2. Zurück zum Dashboard & Test Durchlauf 1
            zeigeStatus('2/3: Starte Test (Runde 1/2)...');
            if (!(await geheZumDashboard())) {
                zeigeStatus('Rückkehr zum Dashboard fehlgeschlagen.');
                return;
            }

            const testTile = await waitForSelector(SELECTORS.dashboardTest, 8000);
            if (!testTile) {
                zeigeStatus('PLU-Test-Button nicht gefunden.');
                return;
            }
            testTile.click();

            const test1Step = await waehleAlleUndStarte();
            if (!test1Step.started) {
                zeigeStatus(`Test 1 nicht gestartet (${test1Step.reason}).`);
                return;
            }

            const test1Res = await runAutoRound('test');
            if (!test1Res.ok) {
                zeigeStatus(`Test 1 abgebrochen (${test1Res.reason}).`);
                return;
            }

            if (stopRequested) return;
            await waitForSelector(SELECTORS.resultTitle, 8000);
            const r1 = leseTestErgebnis();
            zeigeStatus(`3/3: Runde 1 fertig (${r1.correct}). Starte Runde 2...`);

            // 3. Test Durchlauf 2 ("Noch eine Runde" führt direkt zu Schritt 1)
            const nextRoundBtn = await waitForSelector(SELECTORS.resultNextRound, 8000);
            if (!nextRoundBtn) {
                zeigeStatus('Button "Noch eine Runde" nicht gefunden.');
                return;
            }
            nextRoundBtn.click();

            const t2Step = await waehleAlleUndStarte();
            if (!t2Step.started) {
                if (t2Step.reason === 'disabled_or_zero') {
                    zeigeStatus(`Fertig! Runde 1: ${r1.correct} (keine offenen Artikel mehr für Runde 2).`);
                } else {
                    zeigeStatus(`Runde 2 konnte nicht gestartet werden (${t2Step.reason}).`);
                }
                return;
            }

            const test2Res = await runAutoRound('test');
            if (!test2Res.ok) {
                zeigeStatus(`Test 2 abgebrochen (${test2Res.reason}).`);
                return;
            }

            await waitForSelector(SELECTORS.resultTitle, 8000);
            const r2 = leseTestErgebnis();
            zeigeStatus(`Fertig! Test 2: ${r2.correct} (${r2.knowledge})`);
        } finally {
            isBusy = false;
            stopRequested = false;
            buttonEl.innerText = originalLabel;
        }
    }

    function oeffneSpeicherModal() {
        const altModal = document.getElementById('plu-storage-modal');
        if (altModal) altModal.remove();

        const modal = document.createElement('div');
        modal.id = 'plu-storage-modal';
        modal.style.position = 'fixed';
        modal.style.top = '50%';
        modal.style.left = '50%';
        modal.style.transform = 'translate(-50%, -50%)';
        modal.style.width = 'min(450px, 92vw)';
        modal.style.maxHeight = '80vh';
        modal.style.background = '#1a1a1a';
        modal.style.color = '#e0e0e0';
        modal.style.zIndex = '10000000';
        modal.style.borderRadius = '10px';
        modal.style.border = '1px solid rgba(255,255,255,0.1)';
        modal.style.boxShadow = '0px 10px 30px rgba(0,0,0,0.6)';
        modal.style.display = 'flex';
        modal.style.flexDirection = 'column';
        modal.style.overflow = 'hidden';
        modal.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

        const header = document.createElement('div');
        header.style.padding = '12px 16px';
        header.style.background = '#242424';
        header.style.display = 'flex';
        header.style.justifyContent = 'space-between';
        header.style.alignItems = 'center';
        header.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
        header.innerHTML = '<strong style="font-size: 14px; color: #fff;">📦 Gespeicherte PLU-Artikel</strong>';

        const closeBtn = document.createElement('button');
        closeBtn.innerText = '✕';
        closeBtn.style.background = 'transparent';
        closeBtn.style.border = 'none';
        closeBtn.style.color = '#aaa';
        closeBtn.style.fontSize = '14px';
        closeBtn.style.cursor = 'pointer';
        closeBtn.addEventListener('click', () => modal.remove());
        header.appendChild(closeBtn);
        modal.appendChild(header);

        const content = document.createElement('div');
        content.style.padding = '12px';
        content.style.overflowY = 'auto';
        content.style.flex = '1';

        const gespeichertePlus = hohleDaten(STORAGE_KEYS.pluMap) || {};
        const keys = Object.keys(gespeichertePlus).sort();

        if (keys.length === 0) {
            content.innerHTML = '<p style="color: #777; text-align: center; font-size: 12px; margin: 20px 0;">Noch keine Artikel im Speicher hinterlegt.</p>';
        } else {
            const table = document.createElement('table');
            table.style.width = '100%';
            table.style.borderCollapse = 'collapse';
            table.innerHTML = '<thead><tr style="border-bottom: 1px solid #333; text-align: left; font-size: 11px; color: #888;"><th style="padding: 6px;">Artikelname</th><th style="padding: 6px;">PLU</th><th style="padding: 6px; text-align: right;">Aktion</th></tr></thead>';

            const tbody = document.createElement('tbody');
            for (const name of keys) {
                const plu = gespeichertePlus[name];
                const tr = document.createElement('tr');
                tr.style.borderBottom = '1px solid #222';
                tr.style.fontSize = '12px';

                tr.innerHTML = `
                    <td style="padding: 6px; word-break: break-word; color: #ddd;">${escapeHtml(name)}</td>
                    <td style="padding: 6px; font-weight: 600; color: #4caf50;">${escapeHtml(plu)}</td>
                    <td style="padding: 6px; text-align: right;">
                        <button class="edit-btn" data-name="${escapeHtml(name)}" style="background: #2b2b2b; color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.2); padding: 3px 8px; border-radius: 4px; cursor: pointer; margin-right: 4px; font-size: 11px;">Ändern</button>
                        <button class="del-btn" data-name="${escapeHtml(name)}" style="background: #2b2b2b; color: #f87171; border: 1px solid rgba(248, 113, 113, 0.2); padding: 3px 8px; border-radius: 4px; cursor: pointer; font-size: 11px;">Löschen</button>
                    </td>
                `;
                tbody.appendChild(tr);
            }
            table.appendChild(tbody);
            content.appendChild(table);
        }

        modal.appendChild(content);

        content.addEventListener('click', (e) => {
            const target = e.target;
            const name = target.getAttribute('data-name');
            if (!name) return;

            if (target.classList.contains('del-btn')) {
                if (confirm(`Artikel "${name}" wirklich aus dem Speicher löschen?`)) {
                    delete gespeichertePlus[name];
                    speichereDaten(STORAGE_KEYS.pluMap, gespeichertePlus);
                    modal.remove();
                    oeffneSpeicherModal();
                }
            } else if (target.classList.contains('edit-btn')) {
                const neuePlu = prompt(`Neue PLU für "${name}" eingeben:`, gespeichertePlus[name]);
                if (neuePlu !== null && neuePlu.trim() !== '') {
                    gespeichertePlus[name] = neuePlu.trim();
                    speichereDaten(STORAGE_KEYS.pluMap, gespeichertePlus);
                    modal.remove();
                    oeffneSpeicherModal();
                }
            }
        });

        document.body.appendChild(modal);
    }

    function erstelleButtons() {
        if (document.getElementById('plu-menu-container')) return;

        const container = document.createElement('div');
        container.id = 'plu-menu-container';
        container.style.position = 'fixed';
        container.style.bottom = '15px';
        container.style.right = '15px';
        container.style.zIndex = '9999999';
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.alignItems = 'flex-end';
        container.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

        function erstelleMenueButton(text, callback) {
            const btn = document.createElement('button');
            btn.innerText = text;
            btn.style.padding = '7px 10px';
            btn.style.backgroundColor = '#252525';
            btn.style.color = '#dcdcdc';
            btn.style.border = '1px solid rgba(255,255,255,0.06)';
            btn.style.borderRadius = '5px';
            btn.style.fontSize = '11px';
            btn.style.fontWeight = '500';
            btn.style.cursor = 'pointer';
            btn.style.textAlign = 'left';
            btn.style.whiteSpace = 'nowrap';
            btn.style.transition = 'background 0.15s ease';

            btn.addEventListener('mouseenter', () => btn.style.backgroundColor = '#303030');
            btn.addEventListener('mouseleave', () => btn.style.backgroundColor = '#252525');
            btn.addEventListener('click', callback);
            return btn;
        }

        const gearSubmenu = document.createElement('div');
        gearSubmenu.style.display = 'none';
        gearSubmenu.style.flexDirection = 'column';
        gearSubmenu.style.gap = '5px';
        gearSubmenu.style.marginBottom = '6px';
        gearSubmenu.style.background = 'rgba(20, 20, 20, 0.95)';
        gearSubmenu.style.backdropFilter = 'blur(8px)';
        gearSubmenu.style.padding = '8px';
        gearSubmenu.style.borderRadius = '8px';
        gearSubmenu.style.border = '1px solid rgba(255,255,255,0.08)';
        gearSubmenu.style.boxShadow = '0px 6px 16px rgba(0,0,0,0.4)';
        gearSubmenu.style.minWidth = '210px';

        const fullAutoBtn = erstelleMenueButton('🚀 Vollautomatik (Lernen + 2× Test)', () => {
            starteVollautomatik(fullAutoBtn);
        });
        fullAutoBtn.style.backgroundColor = '#1b3a24';
        fullAutoBtn.style.color = '#a7f3d0';
        gearSubmenu.appendChild(fullAutoBtn);

        const lernenBtn = erstelleMenueButton('🎓 PLU ausfüllen & lernen', () => fuehrePluFillAus(false));

        const autoLernenBtn = erstelleMenueButton('▶️ Auto-Play Lernen', async () => {
            if (isBusy) {
                stopRequested = true;
                return;
            }
            isBusy = true;
            stopRequested = false;
            autoLernenBtn.innerText = '⏸️ Lernen Stoppen';
            zeigeStatus('Auto-Play Lernen läuft...');
            const res = await runAutoRound('learn');
            isBusy = false;
            stopRequested = false;
            autoLernenBtn.innerText = '▶️ Auto-Play Lernen';
            zeigeStatus(res.ok ? 'Auto-Play Lernen beendet.' : `Gestoppt (${res.reason}).`);
        });

        const autoTestBtn = erstelleMenueButton('▶️ Auto-Play Test', async () => {
            if (isBusy) {
                stopRequested = true;
                return;
            }
            isBusy = true;
            stopRequested = false;
            autoTestBtn.innerText = '⏸️ Test Stoppen';
            zeigeStatus('Auto-Play Test läuft...');
            const res = await runAutoRound('test');
            isBusy = false;
            stopRequested = false;
            autoTestBtn.innerText = '▶️ Auto-Play Test';
            zeigeStatus(res.ok ? 'Auto-Play Test beendet.' : `Gestoppt (${res.reason}).`);
        });

        gearSubmenu.appendChild(lernenBtn);
        gearSubmenu.appendChild(autoLernenBtn);
        gearSubmenu.appendChild(autoTestBtn);
        gearSubmenu.appendChild(erstelleMenueButton('📦 Speicher anzeigen', oeffneSpeicherModal));

        const resetBtn = erstelleMenueButton('🔄 PLU-Liste zurücksetzen', () => {
            if (confirm('Gespeicherte PLU-Liste wirklich zurücksetzen?')) {
                localStorage.removeItem(STORAGE_KEYS.pluMap);
                localStorage.removeItem(STORAGE_KEYS.namePaths);
                localStorage.removeItem(STORAGE_KEYS.pluPaths);
                zeigeStatus('PLU-Liste zurückgesetzt.');
            }
        });
        gearSubmenu.appendChild(resetBtn);

        container.appendChild(gearSubmenu);

        const bottomRow = document.createElement('div');
        bottomRow.style.display = 'flex';
        bottomRow.style.alignItems = 'center';
        bottomRow.style.gap = '6px';

        const smartActionBtn = erstelleMenueButton('⚡ Smart-Fill', () => {
            const mode = erkenneModus();
            if (mode === 'learn') {
                fuehrePluFillAus(false);
            } else if (mode === 'test') {
                fuehreTestFillAus(false);
            } else {
                starteVollautomatik(fullAutoBtn);
            }
        });
        smartActionBtn.id = 'plu-test-fill-btn';
        smartActionBtn.style.padding = '9px 14px';
        smartActionBtn.style.backgroundColor = '#1e1e1e';
        smartActionBtn.style.color = '#e0e0e0';
        smartActionBtn.style.border = '1px solid rgba(255,255,255,0.1)';
        smartActionBtn.style.borderRadius = '20px';
        smartActionBtn.style.fontSize = '12px';
        smartActionBtn.style.boxShadow = '0px 3px 10px rgba(0,0,0,0.3)';
        bottomRow.appendChild(smartActionBtn);

        const gearBtn = document.createElement('button');
        gearBtn.innerText = '⚙️';
        gearBtn.title = 'Menü öffnen';
        gearBtn.style.padding = '8px 10px';
        gearBtn.style.backgroundColor = '#1e1e1e';
        gearBtn.style.color = '#e0e0e0';
        gearBtn.style.border = '1px solid rgba(255,255,255,0.1)';
        gearBtn.style.borderRadius = '50%';
        gearBtn.style.fontSize = '13px';
        gearBtn.style.boxShadow = '0px 3px 10px rgba(0,0,0,0.3)';
        gearBtn.style.cursor = 'pointer';
        gearBtn.addEventListener('click', () => {
            gearSubmenu.style.display = gearSubmenu.style.display === 'flex' ? 'none' : 'flex';
        });
        bottomRow.appendChild(gearBtn);

        container.appendChild(bottomRow);
        document.body.appendChild(container);
    }

    // Bei Bookmarklet-Injektion ist DOMContentLoaded oft schon vorbei -> direkt prüfen
    if (document.body) {
        erstelleButtons();
        zeigeStatus('Easy-PLU v15 bereit.');
    } else {
        setTimeout(() => {
            erstelleButtons();
            zeigeStatus('Easy-PLU v15 bereit.');
        }, 500);
    }
})();
