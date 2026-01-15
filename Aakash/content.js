/**
 * Multi-Field Paster Content Script
 * 
 * Logic:
 * 1. Listen for Alt + Click to select/deselect input fields.
 * 2. Listen for clicks without Alt to clear selection.
 * 3. Listen for Paste events to insert text into all selected fields.
 */

// Track selected elements
const selectedElements = new Set();

// Helper to check if element is a valid text input
function isValidInput(el) {
    if (!el) return false;
    const items = ['INPUT', 'TEXTAREA'];
    if (!items.includes(el.tagName)) return false;
    
    // For inputs, check types that support text
    if (el.tagName === 'INPUT') {
        const validTypes = ['text', 'password', 'email', 'number', 'search', 'tel', 'url'];
        // HTML5 inputs might be 'date', 'color' etc, but requirements say "text-like types"
        // Let's include most types where pasting text makes sense.
        // If type is missing, it defaults to text.
        const type = (el.type || 'text').toLowerCase();
        return validTypes.includes(type);
    }
    return true; // TEXTAREA is always valid
}

// Toggle selection state
function toggleSelection(el) {
    if (selectedElements.has(el)) {
        selectedElements.delete(el);
        el.classList.remove('multi-paste-selected');
    } else {
        selectedElements.add(el);
        el.classList.add('multi-paste-selected');
    }
}

// Clear all selections
function clearSelection() {
    selectedElements.forEach(el => {
        el.classList.remove('multi-paste-selected');
    });
    selectedElements.clear();
}

/**
 * Update input value in a way that works with React/Vue/Angular
 * Simply setting .value isn't enough for modern frameworks.
 */
function setNativeValue(element, value) {
    const valueSetter = Object.getOwnPropertyDescriptor(element, 'value').set;
    const prototype = Object.getPrototypeOf(element);
    const prototypeValueSetter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
    
    if (valueSetter && valueSetter !== prototypeValueSetter) {
        prototypeValueSetter.call(element, value);
    } else {
        valueSetter.call(element, value);
    }
}

// Handle Click Events
document.addEventListener('click', (e) => {
    // If Alt key is held
    if (e.altKey) {
        // We only care if the target is a valid input
        if (isValidInput(e.target) && !e.target.disabled && !e.target.readOnly) {
            e.preventDefault(); // Prevent focus ripple or other default weirdness if desired, though usually fine to let focus happen.
            // Requirement: "User can select multiple form fields using Alt + Click"
            // Let's stop immediate propagation to prevent other handlers from interfering if needed,
            // but usually stopping propagation on capture phase is aggressive. 
            // We'll just run logic.
            toggleSelection(e.target);
            e.stopPropagation();
            e.stopImmediatePropagation();
        }
    } else {
        // If sticky selection is active, normal click clears it.
        // Requirements: "Normal click clears all selections"
        // "If the user clicks normally (without Alt key) anywhere on the page"
        if (selectedElements.size > 0) {
            clearSelection();
            // Note: We don't prevent default here, so the user can still interact/focus normally on the new target.
        }
    }
}, true); // Use capture phase to handle it before others if possible

// Handle Paste Events
document.addEventListener('paste', (e) => {
    if (selectedElements.size === 0) return;

    // Requirement: "User pastes data using normal Ctrl + V ... Same data appears in all selected fields"
    // Requirement: "Use event.clipboardData.getData('text') only"
    
    // Get text from clipboard event
    const pastedText = (e.clipboardData || window.clipboardData).getData('text');
    
    if (!pastedText) return;

    e.preventDefault(); // Prevent default paste into the focused element only
    e.stopPropagation();

    selectedElements.forEach(el => {
        // Defensive check: verify element is still in DOM (though Sets hold references)
        if (!document.body.contains(el)) return;

        // Set value compatible with frameworks
        // Try standard property set first, then dispatch events
        // Note: For React 15/16+, we need the prototype setter hack usually.
        
        // Simple approach first:
        const originalValue = el.value;
        const newValue = originalValue + pastedText; // Requirements say "inserted into", usually implies appending or replacing selection. 
            // "User holds Alt and clicks... User presses Ctrl+V... Same data appears"
            // A "paste" normally replaces selection or inserts at cursor.
            // Since we're doing bulk paste, managing cursor position for ALL fields is complex and undefined.
            // Most multi-edit tools REPLACE content or APPEND.
            // Let's assume APPEND or REPLACE? 
            // Requirement says "inserted into".
            // Let's just set the value to the pasted text? Or append?
            // "Pasted text must be inserted"
            // I'll stick to REPLACING content for simplicity in bulk operations, 
            // OR finding a way to just set it. 
            // Let's try to just SET the value to equal the pasted text? No, that clears existing data.
            // Let's standard paste behavior (insert at end if no focus?). 
            // Actually, `el.setRangeText` works well if supported.
            
        try {
            // Modern way to insert text at cursor or replace selection
            el.focus();
            
            // Check if execCommand is viable? No, deprecated.
            // Use setRangeText for inputs/textareas
            // This preserves existing text and inserts at cursor (or end if receiving focus moves it to end)
            // But since we are pasting into MULTIPLE fields, we can't focus all of them at once.
            // We iterate.
            
            // For framework compatibility, we usually need to set .value then dispatch 'input'.
            // `setRangeText` updates the value property but might not trigger framework listeners.
            
            // Let's do the robust React-compatible value setter.
            // First, calculate new value.
            let start = el.selectionStart || el.value.length;
            let end = el.selectionEnd || el.value.length;
            
            const pre = el.value.substring(0, start);
            const post = el.value.substring(end);
            const finalValue = pre + pastedText + post;
            
            // Set value
            el.value = finalValue;
            
            // Dispatch 'input' event (Vue, Angular, Vanilla)
            el.dispatchEvent(new Event('input', { bubbles: true }));
            
            // Dispatch 'change' event (React often listens to input, but let's do change too)
            el.dispatchEvent(new Event('change', { bubbles: true }));

            // Attempt React-specific hack for controlled inputs
            // (React overloads the value setter, so we need to call the native one)
            const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
            if (nativeInputValueSetter) {
                nativeInputValueSetter.call(el, finalValue);
            }
            const nativeTextAreaValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
            if (el.tagName === 'TEXTAREA' && nativeTextAreaValueSetter) {
                nativeTextAreaValueSetter.call(el, finalValue);
            }
            
            // Redispatch input for React to pick it up after native set
            const event = new Event('input', { bubbles: true });
            // React 16+ hack: simulate 'simulated' property? No, usually not needed if native setter called.
            // Just bubbling input is usually enough if value actually changed via native setter.
            el.dispatchEvent(event);

        } catch (err) {
            console.error('Multi-Paste Error:', err);
        }
    });

}, true);
