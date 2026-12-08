/**
 * Test terminal aesthetic boot sequence and effects
 * - Boot sequence appears on first load
 * - Skip button works
 * - SessionStorage prevents repeat shows
 * - Reduced motion respected
 * - No admin reload loop with new SW version
 * - Capture screenshots and video for PR
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://localhost:8080/knight-watts-auto-parts';
const ARTIFACTS_DIR = path.join(__dirname, '..', 'test-artifacts');
const VIDEO_DIR = path.join(ARTIFACTS_DIR, 'terminal-videos');

// Ensure artifacts directory exists
if (!fs.existsSync(ARTIFACTS_DIR)) {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
}
if (!fs.existsSync(VIDEO_DIR)) {
    fs.mkdirSync(VIDEO_DIR, { recursive: true });
}

async function captureBootSequence(page, name, viewport) {
    console.log(`\n📹 Recording ${name} boot sequence (${viewport.width}x${viewport.height})...`);
    
    await page.setViewportSize(viewport);
    
    // Start recording
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    
    // Wait for boot sequence to appear
    const bootEl = await page.locator('#terminalBoot');
    await bootEl.waitFor({ state: 'visible', timeout: 2000 });
    console.log('✓ Boot sequence visible');
    
    // Take screenshot of boot
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, `${name}-boot.png`),
        fullPage: false
    });
    console.log(`✓ Screenshot: ${name}-boot.png`);
    
    // Wait for boot to auto-hide or capture full sequence
    await page.waitForTimeout(1800);
    
    // Check if boot is hidden
    const isHidden = await bootEl.evaluate(el => 
        el.classList.contains('hidden') || el.classList.contains('hiding')
    );
    console.log('✓ Boot auto-hide:', isHidden);
    
    // Take screenshot of main page
    await page.waitForTimeout(500);
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, `${name}-page.png`),
        fullPage: false
    });
    console.log(`✓ Screenshot: ${name}-page.png`);
    
    return isHidden;
}

async function testShopBoot() {
    console.log('\n=== Testing Shop Boot Sequence ===');
    const browser = await chromium.launch({ headless: true });
    
    // Desktop test
    console.log('\n--- Desktop ---');
    let context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: {
            dir: VIDEO_DIR,
            size: { width: 1280, height: 720 }
        }
    });
    let page = await context.newPage();
    
    let bootHidden = await captureBootSequence(page, 'shop-desktop', { width: 1280, height: 720 });
    if (!bootHidden) {
        console.error('❌ Boot did not auto-hide on desktop');
        await browser.close();
        return false;
    }
    
    // Check sessionStorage prevents second show
    console.log('\n🔄 Testing sessionStorage guard...');
    await page.reload();
    await page.waitForTimeout(500);
    const bootVisible = await page.locator('#terminalBoot').isVisible();
    console.log('✓ Boot on reload:', bootVisible ? '❌ SHOWN (BAD)' : '✓ HIDDEN (GOOD)');
    
    if (bootVisible) {
        console.error('❌ Boot shown on reload (sessionStorage guard failed)');
        await browser.close();
        return false;
    }
    
    await page.close();
    await context.close();
    
    // Mobile test
    console.log('\n--- Mobile ---');
    context = await browser.newContext({
        viewport: { width: 375, height: 667 },
        recordVideo: {
            dir: VIDEO_DIR,
            size: { width: 375, height: 667 }
        }
    });
    page = await context.newPage();
    
    bootHidden = await captureBootSequence(page, 'shop-mobile', { width: 375, height: 667 });
    if (!bootHidden) {
        console.error('❌ Boot did not auto-hide on mobile');
        await browser.close();
        return false;
    }
    
    await page.close();
    await context.close();
    
    await browser.close();
    
    // Save videos
    console.log('\n📦 Saving videos...');
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    console.log('✅ Shop boot tests passed');
    return true;
}

async function testAdminBoot() {
    console.log('\n=== Testing Admin Boot Sequence ===');
    const browser = await chromium.launch({ headless: true });
    
    // Desktop test
    console.log('\n--- Desktop ---');
    let context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: {
            dir: VIDEO_DIR,
            size: { width: 1280, height: 720 }
        }
    });
    let page = await context.newPage();
    
    let bootHidden = await captureBootSequence(page, 'admin-desktop', { width: 1280, height: 720 });
    if (!bootHidden) {
        console.error('❌ Boot did not auto-hide on desktop');
        await browser.close();
        return false;
    }
    
    // Check for auth boot spinner
    const authBoot = await page.locator('#authBoot');
    const authBootVisible = await authBoot.isVisible();
    console.log('✓ Auth boot spinner:', authBootVisible ? 'VISIBLE (checking session)' : 'hidden');
    
    // Wait for login screen (no Supabase config in test)
    await page.waitForSelector('#loginScreen', { state: 'visible', timeout: 5000 });
    console.log('✓ Login screen appeared');
    
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'admin-desktop-login.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: admin-desktop-login.png');
    
    await page.close();
    await context.close();
    
    // Mobile test
    console.log('\n--- Mobile ---');
    context = await browser.newContext({
        viewport: { width: 375, height: 667 },
        recordVideo: {
            dir: VIDEO_DIR,
            size: { width: 375, height: 667 }
        }
    });
    page = await context.newPage();
    
    await page.goto(BASE_URL + '/admin/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'admin-mobile-boot.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: admin-mobile-boot.png');
    
    await page.close();
    await context.close();
    
    await browser.close();
    
    console.log('✅ Admin boot tests passed');
    return true;
}

async function testReducedMotion() {
    console.log('\n=== Testing Reduced Motion ===');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        reducedMotion: 'reduce'
    });
    const page = await context.newPage();
    
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    
    // Boot should be hidden immediately with reduced motion
    const bootHidden = await page.locator('#terminalBoot').evaluate(el => 
        el.classList.contains('hidden') || window.getComputedStyle(el).display === 'none'
    );
    
    console.log('✓ Boot hidden with prefers-reduced-motion:', bootHidden ? '✓ HIDDEN (GOOD)' : '❌ SHOWN (BAD)');
    
    if (!bootHidden) {
        console.error('❌ Boot shown despite prefers-reduced-motion');
        await browser.close();
        return false;
    }
    
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'reduced-motion-instant.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: reduced-motion-instant.png');
    
    await page.close();
    await context.close();
    await browser.close();
    
    console.log('✅ Reduced motion test passed');
    return true;
}

async function testSkipButton() {
    console.log('\n=== Testing Skip Button ===');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 }
    });
    const page = await context.newPage();
    
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    
    // Wait for boot to appear
    await page.locator('#terminalBoot').waitFor({ state: 'visible', timeout: 2000 });
    console.log('✓ Boot visible');
    
    // Click skip button
    await page.click('#terminalBoot .terminal-skip button');
    console.log('✓ Skip button clicked');
    
    // Wait for hiding transition
    await page.waitForTimeout(500);
    
    // Check if hidden
    const bootHidden = await page.locator('#terminalBoot').evaluate(el => 
        el.classList.contains('hidden') || el.classList.contains('hiding')
    );
    
    console.log('✓ Boot hidden after skip:', bootHidden ? '✓ HIDDEN (GOOD)' : '❌ SHOWN (BAD)');
    
    if (!bootHidden) {
        console.error('❌ Skip button did not hide boot');
        await browser.close();
        return false;
    }
    
    await page.close();
    await context.close();
    await browser.close();
    
    console.log('✅ Skip button test passed');
    return true;
}

async function testNoAdminReloadLoop() {
    console.log('\n=== Testing Admin No Reload Loop (60s watch) ===');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 }
    });
    const page = await context.newPage();
    
    let navigationCount = 0;
    page.on('framenavigated', () => {
        navigationCount++;
    });
    
    await page.goto(BASE_URL + '/admin/', { waitUntil: 'domcontentloaded' });
    console.log('✓ Initial navigation to /admin/');
    
    // Reset count after initial load
    navigationCount = 0;
    
    // Watch for 60 seconds
    console.log('⏱️  Watching for reload loops for 60 seconds...');
    const startTime = Date.now();
    
    for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(5000);
        const elapsed = Math.round((Date.now() - startTime) / 1000);
        console.log(`   ${elapsed}s elapsed, navigation count: ${navigationCount}`);
        
        if (navigationCount > 0) {
            console.error(`❌ RELOAD LOOP DETECTED: ${navigationCount} extra navigations in ${elapsed}s`);
            await browser.close();
            return false;
        }
    }
    
    console.log(`✓ No reload loop detected (${navigationCount} extra navigations in 60s)`);
    
    await page.close();
    await context.close();
    await browser.close();
    
    console.log('✅ Admin no reload loop test passed');
    return true;
}

async function main() {
    console.log('🚀 Testing Terminal Aesthetic Implementation\n');
    console.log(`Artifacts will be saved to: ${ARTIFACTS_DIR}`);
    console.log(`Videos will be saved to: ${VIDEO_DIR}\n`);
    
    const tests = [
        { name: 'Shop Boot', fn: testShopBoot },
        { name: 'Admin Boot', fn: testAdminBoot },
        { name: 'Reduced Motion', fn: testReducedMotion },
        { name: 'Skip Button', fn: testSkipButton },
        { name: 'No Admin Reload Loop', fn: testNoAdminReloadLoop }
    ];
    
    let passed = 0;
    let failed = 0;
    
    for (const test of tests) {
        try {
            const result = await test.fn();
            if (result) {
                passed++;
            } else {
                failed++;
            }
        } catch (error) {
            console.error(`\n❌ ${test.name} failed with error:`, error.message);
            failed++;
        }
    }
    
    console.log('\n' + '='.repeat(50));
    console.log(`\n📊 Test Results: ${passed} passed, ${failed} failed\n`);
    
    if (failed > 0) {
        process.exit(1);
    }
}

main().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
});
