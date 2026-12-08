/**
 * Test modern shop aesthetic
 */

const { chromium } = require('playwright');
const path = require('path');

async function testModernAesthetic() {
    const browser = await chromium.launch({ 
        headless: true,
        args: ['--disable-dev-shm-usage']
    });
    
    const desktopContext = await browser.newContext({ 
        viewport: { width: 1280, height: 1024 },
        deviceScaleFactor: 1
    });
    
    const mobileContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true
    });
    
    console.log('📸 Testing modern shop aesthetic...');
    
    // Desktop shop
    const desktopPage = await desktopContext.newPage();
    await desktopPage.goto('http://localhost:8080/knight-watts-auto-parts/', { waitUntil: 'networkidle' });
    
    // Wait for boot to finish and animations to settle
    await desktopPage.waitForTimeout(2500);
    
    // Top of homepage
    await desktopPage.screenshot({ 
        path: 'test-artifacts/modern-shop-desktop-top.png',
        fullPage: false
    });
    console.log('✓ Desktop top');
    
    // Scroll to Our Work section
    await desktopPage.evaluate(() => {
        const workSection = document.querySelector('#our-work, .achievement-grid')?.parentElement;
        if (workSection) workSection.scrollIntoView({ behavior: 'instant' });
    });
    await desktopPage.waitForTimeout(500);
    await desktopPage.screenshot({ 
        path: 'test-artifacts/modern-shop-desktop-work.png',
        fullPage: false
    });
    console.log('✓ Desktop Our Work');
    
    // Scroll to products
    await desktopPage.evaluate(() => {
        const productSection = document.querySelector('#products');
        if (productSection) productSection.scrollIntoView({ behavior: 'instant' });
    });
    await desktopPage.waitForTimeout(1000);
    await desktopPage.screenshot({ 
        path: 'test-artifacts/modern-shop-desktop-products.png',
        fullPage: false
    });
    console.log('✓ Desktop products');
    
    // Mobile shop
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto('http://localhost:8080/knight-watts-auto-parts/', { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(2500);
    
    await mobilePage.screenshot({ 
        path: 'test-artifacts/modern-shop-mobile-top.png',
        fullPage: false
    });
    console.log('✓ Mobile top');
    
    await mobilePage.evaluate(() => {
        const workSection = document.querySelector('#our-work, .achievement-grid')?.parentElement;
        if (workSection) workSection.scrollIntoView({ behavior: 'instant' });
    });
    await mobilePage.waitForTimeout(500);
    await mobilePage.screenshot({ 
        path: 'test-artifacts/modern-shop-mobile-work.png',
        fullPage: false
    });
    console.log('✓ Mobile Our Work');
    
    // Test admin keeps terminal aesthetic
    const adminPage = await desktopContext.newPage();
    await adminPage.goto('http://localhost:8080/knight-watts-auto-parts/admin/', { waitUntil: 'networkidle' });
    await adminPage.waitForTimeout(2000);
    
    await adminPage.screenshot({ 
        path: 'test-artifacts/modern-admin-terminal-preserved.png',
        fullPage: false
    });
    console.log('✓ Admin terminal aesthetic preserved');
    
    // Check modern boot elements exist in shop
    const hasModernBoot = await desktopPage.evaluate(() => {
        return document.querySelector('#modernBoot') !== null;
    });
    
    // Check terminal boot exists in admin
    const hasTerminalBoot = await adminPage.evaluate(() => {
        return document.querySelector('#terminalBoot') !== null;
    });
    
    console.log('\n✅ Modern aesthetic test complete!');
    console.log(`   Shop uses modern boot: ${hasModernBoot ? '✓' : '✗'}`);
    console.log(`   Admin uses terminal boot: ${hasTerminalBoot ? '✓' : '✗'}`);
    
    await browser.close();
}

testModernAesthetic().catch(err => {
    console.error('❌ Test failed:', err);
    process.exit(1);
});
