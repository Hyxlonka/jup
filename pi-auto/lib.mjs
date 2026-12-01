import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const CONFIG = {
    baseUrl: process.env.EASY_PLU_URL || 'https://easy-plu.knowledge-hero.com',
    profileDir: process.env.EASY_PLU_PROFILE || path.join(__dirname, 'browser-profile'),
    dbFile: process.env.EASY_PLU_DB || path.join(__dirname, 'plu-db.json'),
    logFile: process.env.EASY_PLU_LOG || path.join(__dirname, 'plu-run.log'),
    errorScreenshot: path.join(__dirname, 'last-error.png'),
    testRounds: Number(process.env.TEST_ROUNDS || 2),
    includeGoldPlu: process.env.INCLUDE_GOLD_PLU === '1' || process.argv.includes('--gold'),
    telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
    telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
    discordWebhook: process.env.DISCORD_WEBHOOK_URL || ''
};

export const SELECTORS = {
    dashboardRoot: '[data-testid="dashboard"]',
    dashboardLearn: '[data-testid="dashboard_category_learning"]',
    dashboardTest: '[data-testid="dashboard_category_knowledge_level"]',
    dashboardKnowledge: '[data-testid="dashboard_stat_card_knowledge"]',
    dashboardGold: '[data-testid="dashboard_gold_plu_badge"]',
    dashboardLogoLink: 'a[href="/dashboard"]',
    allArticlesBtn: '[data-testid="execute-all-articles"]',
    goldPluBadgeBtn: '[data-testid="step1_gold_plu_badge"]',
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

export function findChromiumExecutable() {
    if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) {
        return process.env.CHROMIUM_PATH;
    }

    const candidates = [
        // Raspberry Pi OS / Debian / Ubuntu
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome',
        // Windows (falls lokal vorgetestet wird)
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    ];

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }

    throw new Error(
        'Kein Chromium/Chrome gefunden. Auf dem Pi bitte "sudo apt install -y chromium" ausführen oder CHROMIUM_PATH setzen.'
    );
}

export async function launchPersistentBrowser({ headless }) {
    const executablePath = findChromiumExecutable();
    fs.mkdirSync(CONFIG.profileDir, { recursive: true });

    return chromium.launchPersistentContext(CONFIG.profileDir, {
        executablePath,
        headless,
        viewport: { width: 1280, height: 900 },
        locale: 'de-DE',
        args: [
            '--no-sandbox',
            '--disable-dev-shm-usage'
        ]
    });
}

export function logLine(message) {
    const line = `[${new Date().toISOString()}] ${message}`;
    console.log(line);
    try {
        fs.appendFileSync(CONFIG.logFile, line + '\n', 'utf8');
    } catch {
        // Logfile-Fehler soll Lauf nicht abbrechen
    }
}

export async function sendNotification(text) {
    if (CONFIG.telegramToken && CONFIG.telegramChatId) {
        try {
            await fetch(`https://api.telegram.org/bot${CONFIG.telegramToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: CONFIG.telegramChatId,
                    text
                })
            });
        } catch (err) {
            logLine(`Telegram-Versand fehlgeschlagen: ${err.message}`);
        }
    }

    if (CONFIG.discordWebhook) {
        try {
            await fetch(CONFIG.discordWebhook, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: text })
            });
        } catch (err) {
            logLine(`Discord-Versand fehlgeschlagen: ${err.message}`);
        }
    }
}

export function loadPluDb() {
    try {
        if (fs.existsSync(CONFIG.dbFile)) {
            return JSON.parse(fs.readFileSync(CONFIG.dbFile, 'utf8'));
        }
    } catch (err) {
        logLine(`Warnung: plu-db.json konnte nicht gelesen werden: ${err.message}`);
    }
    return {};
}

export function savePluDb(map) {
    fs.writeFileSync(CONFIG.dbFile, JSON.stringify(map, null, 2), 'utf8');
}
