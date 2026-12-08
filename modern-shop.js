/**
 * Modern Shop Aesthetic for Knight Watts Auto Parts
 * <1s boot intro with soft glow, modern transitions
 */

(function() {
    'use strict';
    
    const BOOT_SESSION_KEY = 'kw-modern-boot-shown';
    const BOOT_DURATION = 900; // Under 1 second
    
    /**
     * Check if user prefers reduced motion
     */
    function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    
    /**
     * Check if boot sequence should be shown
     */
    function shouldShowBoot() {
        if (prefersReducedMotion()) return false;
        
        try {
            return !sessionStorage.getItem(BOOT_SESSION_KEY);
        } catch (e) {
            return false;
        }
    }
    
    /**
     * Mark boot as shown for this session
     */
    function markBootShown() {
        try {
            sessionStorage.setItem(BOOT_SESSION_KEY, '1');
        } catch (e) {
            // Ignore
        }
    }
    
    /**
     * Initialize modern boot intro
     */
    function initModernBoot() {
        const bootEl = document.getElementById('modernBoot');
        if (!bootEl) return;
        
        if (!shouldShowBoot()) {
            bootEl.classList.add('hidden');
            return;
        }
        
        // Auto-hide after duration
        setTimeout(function() {
            hideBoot();
        }, BOOT_DURATION);
        
        function hideBoot() {
            markBootShown();
            bootEl.classList.add('hiding');
            setTimeout(function() {
                bootEl.classList.add('hidden');
            }, 300);
        }
    }
    
    /**
     * Smooth section reveal on scroll
     */
    function initSectionReveal() {
        const sections = document.querySelectorAll('section');
        
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.style.opacity = '1';
                    entry.target.style.transform = 'translateY(0)';
                }
            });
        }, {
            threshold: 0.1,
            rootMargin: '0px 0px -50px 0px'
        });
        
        sections.forEach(section => {
            section.style.opacity = '0';
            section.style.transform = 'translateY(30px)';
            section.style.transition = 'opacity 0.8s ease-out, transform 0.8s ease-out';
            observer.observe(section);
        });
    }
    
    /**
     * Initialize page transitions
     */
    function initPageTransitions() {
        const links = document.querySelectorAll('a[href^="./"], a[href^="/"]');
        
        links.forEach(link => {
            link.addEventListener('click', function(e) {
                const href = this.getAttribute('href');
                if (href && href !== '#' && !href.startsWith('#')) {
                    e.preventDefault();
                    document.body.style.opacity = '0.5';
                    document.body.style.transform = 'scale(0.98)';
                    setTimeout(() => {
                        window.location.href = href;
                    }, 200);
                }
            });
        });
    }
    
    // Initialize on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    
    function init() {
        initModernBoot();
        
        if (!prefersReducedMotion()) {
            initSectionReveal();
            initPageTransitions();
        }
    }
})();
