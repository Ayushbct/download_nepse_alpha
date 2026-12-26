const puppeteer = require('puppeteer');
const URL = "https://nepsealpha.com/nepse-chart";
const fileName = 'Broker_Analysis.xlsx';
const today = new Date().toISOString().split('T')[0];
const fs = require('fs');
const crypto = require('crypto');
const xlsx = require('xlsx');
const CACHE_FILE = 'data-cache.json';


(async () => {
    const browser = await puppeteer.launch({
        headless: true,
        executablePath: await getChromeExecutablePath(),
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });

    const page = await browser.newPage();
    await applyStealthSettings(page);

    try {
        const fs = require('fs');

        if (!fs.existsSync('screenshots')) {
            fs.mkdirSync('screenshots', { recursive: true });
        }
        await page.goto(URL, { waitUntil: 'networkidle2' });
        console.log("📄 Page loaded");

        await clickChartIcon(page);
        await clickTopStockDropdown(page);
        

        const tableData = await extractTableData(page);
        await updateExcelIfChanged(tableData);

    } catch (err) {
        console.error("❌ Unexpected error:", err);
    } finally {
        await browser.close();
    }
})();

// -------------------------------------------
// Step Functions
// -------------------------------------------

async function getChromeExecutablePath() {
    const envPath = process.env.CHROME_EXECUTABLE_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
    if (envPath && fs.existsSync(envPath)) {
        console.log(`Using browser from environment path: ${envPath}`);
        return envPath;
    }

    const bundledPath = puppeteer.executablePath();
    if (bundledPath && fs.existsSync(bundledPath)) {
        console.log(`Using bundled Puppeteer browser at: ${bundledPath}`);
        return bundledPath;
    }

    const systemPaths = [
        '/usr/bin/chromium-browser',
        '/usr/bin/chromium',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome'
    ];

    for (const candidate of systemPaths) {
        if (fs.existsSync(candidate)) {
            console.log(`Using system browser at: ${candidate}`);
            return candidate;
        }
    }

    throw new Error(
        'Could not find a Chrome/Chromium executable. Install Chromium or set CHROME_EXECUTABLE_PATH.'
    );
}

async function applyStealthSettings(page) {
    await page.setUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36"
    );
    await page.evaluateOnNewDocument(() => {
        Object.defineProperty(navigator, 'webdriver', {
            get: () => undefined,
        });
    });
}

async function clickChartIcon(page) {
    try {
        await page.waitForSelector('i.fa-line-chart');
        const chartIcon = await page.$('i.fa-line-chart');
        
        if (chartIcon) {
            await chartIcon.click();
            console.log("✅ Chart icon clicked");
            await delay(2000);
            // Take screenshot
            // await page.screenshot({path: `screenshots/clickChartIcon.png`,fullPage: true});
        } else {
            console.log("❌ Chart icon not found");
        }
    } catch (err) {
        console.error("❌ Failed to click chart icon", err);
    }
}
async function clickTopStockDropdown(page) {
    try {
        // Step 1: Click Top Stocks dropdown
        const selector = '#app > div.v-application--wrap > div.split.d-flex.with-side-menu > div:nth-child(3) > div > div.side-bar-menu-items > div > div.ts-classic > div > header > button.ts-picker';

        await page.waitForSelector(selector, {
            visible: true,
            timeout: 10000
        });

        await page.click(selector);

        console.log("✅ Top stocks dropdown clicked");

        await delay(1000);

        // await page.screenshot({path: 'screenshots/clickedTopstocksDropdown.png',fullPage: true});

        // Step 2: Click Prime Picks
        const items = await page.$$eval(
            '.v-list-item__title',
            elements => elements
                .filter(el => el.offsetParent !== null)
                .map(el => el.innerText.trim())
        );

        console.log("Available dropdown items:", items);

        const targetText = "Prime Picks";

        const clicked = await page.evaluate((targetText) => {
            const elements = [...document.querySelectorAll('.v-list-item__title')];

            const target = elements.find(el =>
                el.offsetParent !== null &&
                el.innerText.trim() === targetText
            );

            if (target) {
                target.click();
                return true;
            }

            return false;
        }, targetText);

        if (!clicked) {
            throw new Error(`Dropdown item "${targetText}" not found`);
        }

        console.log("✅ Prime Picks clicked");

        await delay(2000);

        // await page.screenshot({path: 'screenshots/clickedPrimePicks.png',fullPage: true});

        // Step 3: Click Broker Picks tab
        const brokerPicksSelector = '#app > div.v-application--wrap > div.split.d-flex.with-side-menu > div:nth-child(3) > div > div.side-bar-menu-items > div > div.split.ts-split > div.ts-pane.ts-pane--top.split.split-vertical > div > div > div > div.pp-tabbar > div > button:nth-child(10)';

        await page.waitForSelector(brokerPicksSelector, {
            visible: true,
            timeout: 10000
        });

        // Verify tab text before clicking
        const brokerText = await page.$eval(
            brokerPicksSelector,
            el => el.innerText.trim()
        );

        console.log("Broker tab text:", brokerText);

        if (brokerText.toLowerCase() !== "broker picks") {
            throw new Error(`Expected "Broker Picks", but found "${brokerText}"`);
        }

        await page.click(brokerPicksSelector);

        console.log("✅ Broker Picks clicked");

        await delay(2000);

        // Step 4: Take screenshot
        // await page.screenshot({path: 'screenshots/clickedBrokerPicks.png',fullPage: true});

    } catch (err) {
        console.error("❌ Failed to navigate Top Stocks:", err);
    }
}



async function extractTableData(page) {
    const data = [];
    try {
        await page.waitForSelector('table thead tr', { timeout: 10000 });
        const headers = await page.$$eval('table thead tr th', ths => ths.map(th => th.innerText.trim()));
        data.push(headers);

        await page.waitForSelector('table tbody tr', { timeout: 20000 });
        const rows = await page.$$('table tbody tr');

        console.log(`✅ Found ${rows.length} data rows`);
        for (let row of rows) {
            const cells = await row.$$eval('td', tds => tds.map(td => td.innerText.trim()).filter(text => text !== ""));
            if (cells.length === 1 && cells[0].toLowerCase() === "no data available") {
                console.log("⏭️ Skipping 'no data available' row");
                continue;
            }
            // console.log(cells.join(" | "));
            data.push(cells);
        }
    } catch (err) {
        console.error("❌ Failed to extract table data", err);
    }
    return data;
}


// Helper: Compute SHA-256 hash of table data
function getTableHash(data) {
    return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

// Load or initialize cache
function loadCache() {
    if (fs.existsSync(CACHE_FILE)) {
        try {
            return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
        } catch {
            console.warn("⚠️ Failed to parse cache, starting fresh.");
        }
    }
    return {};
}

// Save cache to disk
function saveCache(cache) {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

async function updateExcelIfChanged(tableData) {
    if (tableData.length === 0) {
        console.log("❌ No data to write to Excel.");
        return;
    }

    const dataHash = getTableHash(tableData);
    const cache = loadCache();

    let workbook;
    if (fs.existsSync(fileName)) {
        workbook = xlsx.readFile(fileName);

        // Preload hashes for existing sheets if not cached
        for (const sheetName of workbook.SheetNames) {
            // Skip if hash already cached
            if (Object.values(cache).includes(sheetName)) continue;

            const sheet = workbook.Sheets[sheetName];
            const sheetData = xlsx.utils.sheet_to_json(sheet, { header: 1 });

            const sheetHash = getTableHash(sheetData);
            if (!cache[sheetHash]) {
                cache[sheetHash] = sheetName;
                console.log(`🔄 Cached hash for existing sheet '${sheetName}'`);
            }
        }
        saveCache(cache);
    } else {
        workbook = xlsx.utils.book_new();
        console.log("📘 Creating new workbook.");
    }

    if (cache[dataHash]) {
        console.log(`🟡 Data already processed (first seen on ${cache[dataHash]}). Skipping XLSX update.`);
        return;
    }

    let shouldWrite = true;

    if (workbook.SheetNames.includes(today)) {
        const existingSheet = workbook.Sheets[today];
        const existingData = xlsx.utils.sheet_to_json(existingSheet, { header: 1 });

        const sameLength = existingData.length === tableData.length;
        const sameContent = sameLength && existingData.every((row, i) =>
            JSON.stringify(row) === JSON.stringify(tableData[i])
        );

        if (sameContent) {
            console.log("🟡 Same data already exists in today's sheet. Skipping update.");
            shouldWrite = false;
        } else {
            console.log("🔁 Today's sheet exists but data is different. Replacing sheet.");
            delete workbook.Sheets[today];
            workbook.SheetNames = workbook.SheetNames.filter(name => name !== today);
        }
    } else {
        console.log("📄 Workbook exists but today's sheet is new.");
    }

    if (shouldWrite) {
        const worksheet = xlsx.utils.aoa_to_sheet(tableData);
        workbook.SheetNames.unshift(today);
        workbook.Sheets[today] = worksheet;
        xlsx.writeFile(workbook, fileName);
        console.log(`✅ Excel updated with sheet '${today}'`);

        // Save new data hash in cache
        cache[dataHash] = today;
        saveCache(cache);
    }
}






function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
