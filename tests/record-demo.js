/**
 * Record a demonstration of the terminal aesthetic
 * Shows boot sequence, navigation, and effects on both shop and admin
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE_URL = 'http://localhost:8080/knight-watts-auto-parts';
const ARTIFACTS_DIR = path.join(__dirname, '..', 'test-artifacts');
const TEMP_VIDEO_DIR = path.join(ARTIFACTS_DIR, 'temp-videos');

if (!fs.existsSync(TEMP_VIDEO_DIR)) {
    fs.mkdirSync(TEMP_VIDEO_DIR, { recursive: true });
}

async function recordShopDemo() {
    console.log('\n📹 Recording Shop Demo...');
    const browser = await chromium.launch({ 
        headless: true,
        slowMo: 100 // Slow down for visibility
    });
    
    // Desktop demo
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: {
            dir: TEMP_VIDEO_DIR,
            size: { width: 1280, height: 720 }
        }
    });
    const page = await context.newPage();
    
    // Navigate - shows boot sequence
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    console.log('✓ Loaded shop with boot sequence');
    
    // Wait for boot to complete
    await page.waitForTimeout(2000);
    
    // Scroll down to trigger heading decode effects
    await page.evaluate(() => window.scrollTo(0, 500));
    await page.waitForTimeout(1000);
    
    await page.evaluate(() => window.scrollTo(0, 1000));
    await page.waitForTimeout(1000);
    
    // Navigate to another page (shows transition)
    await page.click('a[href="filaments.html"]');
    console.log('✓ Navigating to filaments page (shows transition)');
    await page.waitForTimeout(2000);
    
    // Close and save video
    const videoPath = await page.video().path();
    await page.close();
    await context.close();
    await browser.close();
    
    // Copy video to final location
    const finalPath = path.join(ARTIFACTS_DIR, 'shop-demo-desktop.webm');
    fs.copyFileSync(videoPath, finalPath);
    console.log(`✅ Shop demo saved: ${finalPath}`);
    
    return finalPath;
}

async function recordAdminDemo() {
    console.log('\n📹 Recording Admin Demo...');
    const browser = await chromium.launch({ 
        headless: true,
        slowMo: 100
    });
    
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: {
            dir: TEMP_VIDEO_DIR,
            size: { width: 1280, height: 720 }
        }
    });
    const page = await context.newPage();
    
    // Navigate - shows boot sequence
    await page.goto(BASE_URL + '/admin/', { waitUntil: 'networkidle' });
    console.log('✓ Loaded admin with boot sequence');
    
    // Wait for boot to complete
    await page.waitForTimeout(2000);
    
    // Auth boot spinner should show briefly
    await page.waitForTimeout(1000);
    
    // Close and save video
    const videoPath = await page.video().path();
    await page.close();
    await context.close();
    await browser.close();
    
    // Copy video to final location
    const finalPath = path.join(ARTIFACTS_DIR, 'admin-demo-desktop.webm');
    fs.copyFileSync(videoPath, finalPath);
    console.log(`✅ Admin demo saved: ${finalPath}`);
    
    return finalPath;
}

async function recordMobileDemo() {
    console.log('\n📹 Recording Mobile Demo...');
    const browser = await chromium.launch({ 
        headless: true,
        slowMo: 100
    });
    
    const context = await browser.newContext({
        viewport: { width: 375, height: 667 },
        recordVideo: {
            dir: TEMP_VIDEO_DIR,
            size: { width: 375, height: 667 }
        }
    });
    const page = await context.newPage();
    
    // Navigate - shows boot sequence
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    console.log('✓ Loaded shop on mobile with boot sequence');
    
    // Wait for boot to complete
    await page.waitForTimeout(2000);
    
    // Scroll
    await page.evaluate(() => window.scrollTo(0, 500));
    await page.waitForTimeout(1000);
    
    // Close and save video
    const videoPath = await page.video().path();
    await page.close();
    await context.close();
    await browser.close();
    
    // Copy video to final location
    const finalPath = path.join(ARTIFACTS_DIR, 'shop-demo-mobile.webm');
    fs.copyFileSync(videoPath, finalPath);
    console.log(`✅ Mobile demo saved: ${finalPath}`);
    
    return finalPath;
}

async function main() {
    console.log('🎬 Recording Terminal Aesthetic Demos\n');
    
    try {
        await recordShopDemo();
        await recordAdminDemo();
        await recordMobileDemo();
        
        console.log('\n✅ All demos recorded successfully!');
        console.log(`\nVideos saved in: ${ARTIFACTS_DIR}/`);
        
        // Clean up temp directory
        fs.rmSync(TEMP_VIDEO_DIR, { recursive: true, force: true });
        
    } catch (error) {
        console.error('\n❌ Demo recording failed:', error.message);
        process.exit(1);
    }
}

main();
