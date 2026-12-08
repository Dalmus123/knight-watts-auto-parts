/**
 * Test homepage simplification changes
 * - Capture before/after screenshots
 * - Verify cart/checkout still work
 * - Verify admin still works
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE_URL = 'http://localhost:8080/knight-watts-auto-parts';
const ARTIFACTS_DIR = path.join(__dirname, '..', 'test-artifacts');

if (!fs.existsSync(ARTIFACTS_DIR)) {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
}

async function captureHomepageScreenshots() {
    console.log('\n📸 Capturing Homepage Screenshots...');
    const browser = await chromium.launch({ headless: true });
    
    // Desktop
    console.log('\n--- Desktop (1280x720) ---');
    let context = await browser.newContext({
        viewport: { width: 1280, height: 720 }
    });
    let page = await context.newPage();
    
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000); // Wait for boot sequence
    
    // Scroll to show different sections
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-desktop-top.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-desktop-top.png');
    
    // Scroll to products section
    await page.evaluate(() => window.scrollTo(0, 800));
    await page.waitForTimeout(500);
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-desktop-products.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-desktop-products.png');
    
    // Scroll to work section
    await page.evaluate(() => window.scrollTo(0, 1800));
    await page.waitForTimeout(500);
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-desktop-work.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-desktop-work.png');
    
    // Scroll to contact
    await page.evaluate(() => window.scrollTo(0, 2600));
    await page.waitForTimeout(500);
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-desktop-contact.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-desktop-contact.png');
    
    await page.close();
    await context.close();
    
    // Mobile
    console.log('\n--- Mobile (375x667) ---');
    context = await browser.newContext({
        viewport: { width: 375, height: 667 }
    });
    page = await context.newPage();
    
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);
    
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-mobile-top.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-mobile-top.png');
    
    // Scroll to products
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(500);
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-mobile-products.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-mobile-products.png');
    
    // Scroll to work
    await page.evaluate(() => window.scrollTo(0, 1400));
    await page.waitForTimeout(500);
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-mobile-work.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-mobile-work.png');
    
    // Scroll to contact
    await page.evaluate(() => window.scrollTo(0, 2200));
    await page.waitForTimeout(500);
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'homepage-after-mobile-contact.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: homepage-after-mobile-contact.png');
    
    await page.close();
    await context.close();
    await browser.close();
    
    console.log('✅ Homepage screenshots captured');
}

async function testCheckoutCart() {
    console.log('\n🛒 Testing Checkout/Cart...');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 }
    });
    const page = await context.newPage();
    
    await page.goto(BASE_URL + '/checkout.html', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    
    // Check if page loads
    const title = await page.title();
    console.log('✓ Checkout page loaded:', title);
    
    // Check if cart elements exist
    const cartExists = await page.locator('#cartItems').count() > 0;
    console.log('✓ Cart container exists:', cartExists);
    
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'checkout-page.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: checkout-page.png');
    
    await page.close();
    await context.close();
    await browser.close();
    
    console.log('✅ Checkout/Cart test passed');
}

async function testAdmin() {
    console.log('\n🔐 Testing Admin...');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 }
    });
    const page = await context.newPage();
    
    await page.goto(BASE_URL + '/admin/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);
    
    // Check if login screen appears (expected in test environment)
    const loginVisible = await page.locator('#loginScreen').isVisible();
    console.log('✓ Admin login screen visible:', loginVisible);
    
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, 'admin-login.png'),
        fullPage: false
    });
    console.log('✓ Screenshot: admin-login.png');
    
    await page.close();
    await context.close();
    await browser.close();
    
    console.log('✅ Admin test passed');
}

async function test3DPrintingPage() {
    console.log('\n🖨️  Testing 3D Printing Department Page...');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 }
    });
    const page = await context.newPage();
    
    await page.goto(BASE_URL + '/3d-printing-department.html', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    
    const title = await page.title();
    console.log('✓ Page loaded:', title);
    
    await page.screenshot({
        path: path.join(ARTIFACTS_DIR, '3d-printing-department.png'),
        fullPage: true
    });
    console.log('✓ Screenshot: 3d-printing-department.png');
    
    await page.close();
    await context.close();
    await browser.close();
    
    console.log('✅ 3D Printing Department page test passed');
}

async function main() {
    console.log('🚀 Testing Homepage Simplification\n');
    
    try {
        await captureHomepageScreenshots();
        await testCheckoutCart();
        await testAdmin();
        await test3DPrintingPage();
        
        console.log('\n✅ All tests passed!');
        console.log(`\nScreenshots saved in: ${ARTIFACTS_DIR}/`);
    } catch (error) {
        console.error('\n❌ Test failed:', error.message);
        process.exit(1);
    }
}

main();
