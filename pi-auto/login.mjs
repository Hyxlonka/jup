import { CONFIG, SELECTORS, launchPersistentBrowser, logLine } from './lib.mjs';

async function main() {
    logLine('Starte interaktives Browser-Fenster für einmaligen Lidl-SSO-Login...');
    const context = await launchPersistentBrowser({ headless: false });

    try {
        const page = context.pages()[0] || await context.newPage();
        await page.goto(`${CONFIG.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });

        console.log('\nBitte jetzt im geöffneten Browser-Fenster über das Lidl-SSO einloggen.');
        console.log('Das Skript wartet automatisch (bis zu 5 Minuten), bis das Dashboard geladen ist...\n');

        await page.waitForSelector(SELECTORS.dashboardRoot, { timeout: 300000 });
        await page.waitForTimeout(1500);

        logLine(`Login erfolgreich! Session wurde in "${CONFIG.profileDir}" gespeichert.`);
    } finally {
        await context.close();
    }
}

main().catch((err) => {
    console.error('Login-Fehler:', err);
    process.exit(1);
});
