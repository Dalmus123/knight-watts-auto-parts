/**
 * Test header z-index fix - header elements should always be above hero
 */

const { chromium } = require('playwright');

async function testHeaderZIndex() {
    const browser = await chromium.launch({ headless: true });
    
    // Desktop test
    const desktopContext = await browser.newContext({ 
        viewport: { width: 1280, height: 900 }
    });
    
    console.log('\n🔍 Testing header z-index fix...\n');
    
    const page = await desktopContext.newPage();
    await page.goto('http://localhost:8080/knight-watts-auto-parts/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(2500);
    
    // Check z-index values
    const zIndexes = await page.evaluate(() => {
        const header = document.querySelector('.header');
        const hero = document.querySelector('.hero');
        const modernBoot = document.getElementById('modernBoot');
        
        return {
            header: header ? {
                zIndex: window.getComputedStyle(header).zIndex,
                position: window.getComputedStyle(header).position,
                visible: header.offsetHeight > 0
            } : null,
            hero: hero ? {
                zIndex: window.getComputedStyle(hero).zIndex,
                position: window.getComputedStyle(hero).position
            } : null,
            boot: modernBoot ? {
                zIndex: window.getComputedStyle(modernBoot).zIndex
            } : null
        };
    });
    
    console.log('Desktop Z-Index Values:');
    console.log(`  Header: z-index=${zIndexes.header?.zIndex}, position=${zIndexes.header?.position}`);
    console.log(`  Hero: z-index=${zIndexes.hero?.zIndex}`);
    console.log(`  Boot: z-index=${zIndexes.boot?.zIndex}`);
    
    const headerZ = parseInt(zIndexes.header?.zIndex) || 0;
    const heroZ = parseInt(zIndexes.hero?.zIndex) || 0;
    const bootZ = parseInt(zIndexes.boot?.zIndex) || 0;
    
    const headerAboveHero = headerZ > heroZ;
    const headerAboveBoot = headerZ > bootZ;
    
    console.log(`\n  ${headerAboveHero ? '✓' : '✗'} Header z-index (${headerZ}) > Hero z-index (${heroZ})`);
    console.log(`  ${headerAboveBoot ? '✓' : '✗'} Header z-index (${headerZ}) > Boot z-index (${bootZ})`);
    
    // Test logged-out state
    await page.screenshot({ 
        path: 'test-artifacts/header-zindex-logged-out-desktop.png',
        fullPage: false
    });
    console.log('\n✓ Desktop logged-out screenshot captured');
    
    // Simulate logged-in state by adding account button
    await page.evaluate(() => {
        const headerActions = document.querySelector('.header-actions');
        if (headerActions && !document.querySelector('.account-button')) {
            const accountBtn = document.createElement('div');
            accountBtn.className = 'account-button';
            accountBtn.style.cssText = 'position: relative; padding: 8px 16px; background: rgba(255,255,255,0.1); border-radius: 8px; cursor: pointer;';
            accountBtn.innerHTML = `
                <div style="font-size: 14px; color: #fff;">testuser@example.com</div>
                <div class="account-dropdown" style="position: absolute; top: 100%; right: 0; margin-top: 8px; min-width: 200px; background: #1a1a1a; border: 1px solid #333; border-radius: 8px; padding: 8px; display: block; z-index: 100;">
                    <div style="padding: 12px; color: #e0e0e0; border-bottom: 1px solid #333;">
                        <div style="font-weight: 600;">testuser@example.com</div>
                        <div style="font-size: 12px; color: #888; margin-top: 4px;">Customer Account</div>
                    </div>
                    <div style="padding: 8px 0;">
                        <a href="#" style="display: block; padding: 10px 12px; color: #e0e0e0; text-decoration: none; border-radius: 4px;">My Orders</a>
                        <a href="#" style="display: block; padding: 10px 12px; color: #e0e0e0; text-decoration: none; border-radius: 4px;">Account Settings</a>
                        <a href="#" style="display: block; padding: 10px 12px; color: #e0e0e0; text-decoration: none; border-radius: 4px;">Sign Out</a>
                    </div>
                </div>
            `;
            headerActions.insertBefore(accountBtn, headerActions.firstChild);
        }
    });
    
    await page.waitForTimeout(500);
    
    // Check if dropdown is visible (not clipped)
    const dropdownVisible = await page.evaluate(() => {
        const dropdown = document.querySelector('.account-dropdown');
        if (!dropdown) return false;
        
        const rect = dropdown.getBoundingClientRect();
        const style = window.getComputedStyle(dropdown);
        
        return {
            height: rect.height,
            bottom: rect.bottom,
            display: style.display,
            zIndex: style.zIndex,
            isVisible: rect.height > 0 && style.display !== 'none'
        };
    });
    
    console.log('\nAccount Dropdown Check:');
    console.log(`  Visible: ${dropdownVisible.isVisible ? '✓' : '✗'}`);
    console.log(`  Height: ${dropdownVisible.height}px`);
    console.log(`  Z-index: ${dropdownVisible.zIndex}`);
    
    await page.screenshot({ 
        path: 'test-artifacts/header-zindex-logged-in-desktop.png',
        fullPage: false
    });
    console.log('\n✓ Desktop logged-in with dropdown screenshot captured');
    
    // Mobile test
    const mobileContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true
    });
    
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto('http://localhost:8080/knight-watts-auto-parts/', { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(2500);
    
    await mobilePage.screenshot({ 
        path: 'test-artifacts/header-zindex-mobile.png',
        fullPage: false
    });
    console.log('✓ Mobile screenshot captured');
    
    const allOk = headerAboveHero && headerAboveBoot && dropdownVisible.isVisible;
    console.log(`\n${allOk ? '✅' : '❌'} Overall: ${allOk ? 'Header always on top' : 'Issues detected'}\n`);
    
    await browser.close();
    return allOk;
}

testHeaderZIndex().catch(err => {
    console.error('❌ Test failed:', err);
    process.exit(1);
});
