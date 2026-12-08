/**
 * Secure Intelligence Terminal Effects for Knight Watts Auto Parts
 * Boot sequences, page transitions, and loading state styling
 */

(function() {
    'use strict';
    
    const BOOT_SESSION_KEY = 'kw-terminal-boot-shown';
    const BOOT_DURATION = 1500; // Total boot sequence duration in ms
    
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
            // sessionStorage blocked (private mode)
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
            // Ignore storage errors
        }
    }
    
    /**
     * Initialize terminal boot sequence
     */
    function initTerminalBoot() {
        const bootEl = document.getElementById('terminalBoot');
        if (!bootEl) return;
        
        if (!shouldShowBoot()) {
            bootEl.classList.add('hidden');
            return;
        }
        
        // Skip button handler
        const skipBtn = bootEl.querySelector('.terminal-skip button');
        if (skipBtn) {
            skipBtn.addEventListener('click', function() {
                hideBoot();
            });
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
            }, 400); // Match CSS transition duration
        }
    }
    
    /**
     * Page transition effect
     */
    function triggerPageTransition(callback) {
        if (prefersReducedMotion()) {
            if (callback) callback();
            return;
        }
        
        const transition = document.createElement('div');
        transition.className = 'page-transition active';
        document.body.appendChild(transition);
        
        setTimeout(function() {
            if (callback) callback();
            transition.remove();
        }, 400);
    }
    
    /**
     * Apply decode effect to heading
     */
    function applyDecodeEffect(element) {
        if (prefersReducedMotion()) return;
        if (!element || element.classList.contains('decoding')) return;
        
        const text = element.textContent;
        element.setAttribute('data-text', text);
        element.classList.add('decode-text', 'decoding');
        
        setTimeout(function() {
            element.classList.remove('decoding');
        }, 600);
    }
    
    /**
     * Enhance navigation with page transitions
     */
    function enhanceNavigation() {
        // Intercept hash changes for SPA-style navigation
        if (window.location.pathname.includes('/admin/')) {
            // Admin panel hash navigation
            window.addEventListener('hashchange', function() {
                const pageTitle = document.getElementById('pageTitle');
                if (pageTitle) {
                    setTimeout(function() {
                        applyDecodeEffect(pageTitle);
                    }, 100);
                }
            });
        }
        
        // Intercept regular navigation links
        document.addEventListener('click', function(e) {
            const link = e.target.closest('a');
            if (!link) return;
            if (link.target === '_blank') return;
            if (link.href.includes('#')) return;
            if (link.hostname !== window.location.hostname) return;
            
            // Don't animate cart/checkout quick actions
            if (link.href.includes('checkout.html')) return;
            
            const href = link.href;
            e.preventDefault();
            
            triggerPageTransition(function() {
                window.location.href = href;
            });
        }, true);
    }
    
    /**
     * Style existing loading spinners
     */
    function enhanceLoadingStates() {
        // Observe DOM for dynamically added spinners
        if (typeof MutationObserver !== 'undefined') {
            const observer = new MutationObserver(function(mutations) {
                mutations.forEach(function(mutation) {
                    mutation.addedNodes.forEach(function(node) {
                        if (node.nodeType === 1) {
                            // Add terminal-loading class to loading indicators
                            if (node.classList && 
                                (node.classList.contains('loading') || 
                                 node.classList.contains('spinner') ||
                                 node.textContent.toLowerCase().includes('loading'))) {
                                node.classList.add('loading-text');
                            }
                        }
                    });
                });
            });
            
            observer.observe(document.body, {
                childList: true,
                subtree: true
            });
        }
    }
    
    /**
     * Apply decode effect to section headings on scroll
     */
    function enhanceHeadings() {
        if (prefersReducedMotion()) return;
        
        const headings = document.querySelectorAll('h1, h2, h3');
        const observer = new IntersectionObserver(function(entries) {
            entries.forEach(function(entry) {
                if (entry.isIntersecting && !entry.target.dataset.decoded) {
                    applyDecodeEffect(entry.target);
                    entry.target.dataset.decoded = 'true';
                }
            });
        }, {
            threshold: 0.5
        });
        
        headings.forEach(function(heading) {
            observer.observe(heading);
        });
    }
    
    /**
     * Initialize all terminal effects
     */
    function init() {
        // Boot sequence (runs immediately if conditions met)
        initTerminalBoot();
        
        // Wait for DOM to be ready for other effects
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function() {
                enhanceNavigation();
                enhanceLoadingStates();
                enhanceHeadings();
            });
        } else {
            enhanceNavigation();
            enhanceLoadingStates();
            enhanceHeadings();
        }
    }
    
    // Export utilities to window for use by other scripts
    window.terminalEffects = {
        triggerPageTransition: triggerPageTransition,
        applyDecodeEffect: applyDecodeEffect,
        prefersReducedMotion: prefersReducedMotion
    };
    
    // Auto-initialize
    init();
})();
