// DOM Elements
const flowerCards = document.querySelectorAll('.flower-card');
const wrapCards = document.querySelectorAll('.wrap-card');
const selectedFlowerDiv = document.getElementById('selectedFlower');
const selectedFlowerName = document.getElementById('selectedFlowerName');
const generateBtn = document.getElementById('generateBtn');
const galleryGrid = document.getElementById('galleryGrid');
const galleryEmpty = document.getElementById('galleryEmpty');
const errorMessage = document.getElementById('errorMessage');
const loadingPhrase = document.getElementById('loadingPhrase');
const authGate = document.getElementById('authGate');
const authForm = document.getElementById('authForm');
const authPasswordInput = document.getElementById('authPasswordInput');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authError = document.getElementById('authError');

// State
let selectedFlower = null;
let selectedWrap = null;
let generatedImages = JSON.parse(localStorage.getItem('generatedImages') || '[]');
let loadingIntervalId = null;
let loadingTimeoutId = null;
let appPassword = sessionStorage.getItem('appPassword') || '';
let appInitialized = false;

const loadingPhrases = [
    "2eno sara7a I really don't have time for this right now"
];

function lockApp() {
    if (authGate) {
        authGate.style.display = 'flex';
    }
}

function unlockApp() {
    if (authGate) {
        authGate.style.display = 'none';
    }
}

function setAuthError(message) {
    if (!authError) {
        return;
    }
    authError.textContent = message;
    authError.style.display = message ? 'block' : 'none';
}

function authHeaders(headers = {}) {
    return {
        ...headers,
        'X-App-Password': appPassword
    };
}

async function apiFetch(url, options = {}) {
    const nextOptions = {
        ...options,
        headers: authHeaders(options.headers || {})
    };
    const response = await fetch(url, nextOptions);
    if (response.status === 401) {
        appPassword = '';
        sessionStorage.removeItem('appPassword');
        lockApp();
    }
    return response;
}

async function verifyPassword(password) {
    const response = await fetch('/api/flowers', {
        headers: {
            'X-App-Password': password
        }
    });
    return response.ok;
}

function initializeApp() {
    if (appInitialized) {
        return;
    }
    appInitialized = true;
    loadGallery();
    loadFlowerImages();

    if (flowerCards.length > 0) {
        flowerCards[0].click();
    }

    if (wrapCards.length > 0) {
        wrapCards[0].click();
    }
}

async function handleUnlock(password, showError = true) {
    const trimmedPassword = (password || '').trim();
    if (!trimmedPassword) {
        if (showError) {
            setAuthError('Password is required.');
        }
        return false;
    }

    if (authSubmitBtn) {
        authSubmitBtn.disabled = true;
    }
    setAuthError('');

    try {
        const ok = await verifyPassword(trimmedPassword);
        if (!ok) {
            if (showError) {
                setAuthError('Wrong password.');
            }
            return false;
        }

        appPassword = trimmedPassword;
        sessionStorage.setItem('appPassword', appPassword);
        unlockApp();
        initializeApp();
        return true;
    } catch {
        if (showError) {
            setAuthError('Unable to verify password right now.');
        }
        return false;
    } finally {
        if (authSubmitBtn) {
            authSubmitBtn.disabled = false;
        }
    }
}

if (authForm) {
    authForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        await handleUnlock(authPasswordInput ? authPasswordInput.value : '');
    });
}

if (appPassword) {
    handleUnlock(appPassword, false).then((ok) => {
        if (!ok) {
            lockApp();
        }
    });
} else {
    lockApp();
}

// Flower card selection
flowerCards.forEach(card => {
    card.addEventListener('click', () => {
        // Remove selected class from all cards
        flowerCards.forEach(c => c.classList.remove('selected'));
        
        // Add selected class to clicked card
        card.classList.add('selected');
        
        // Update selected flower
        selectedFlower = card.dataset.flower;
        selectedFlowerName.textContent = selectedFlower;
        selectedFlowerDiv.style.display = 'block';
        
        updateGenerateButton();
    });
});

wrapCards.forEach(card => {
    card.addEventListener('click', () => {
        wrapCards.forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        selectedWrap = card.dataset.wrap;
        updateGenerateButton();
    });
});

// Generate button
generateBtn.addEventListener('click', async () => {
    if (!selectedFlower) {
        showError('Please select a flower first');
        return;
    }
    
    // Show loading state
    generateBtn.disabled = true;
    generateBtn.querySelector('.btn-text').style.display = 'none';
    generateBtn.querySelector('.btn-loader').style.display = 'block';
    errorMessage.style.display = 'none';
    startLoadingPhrases();
    
    try {
        const startResponse = await apiFetch('/api/generate', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                flower_type: selectedFlower,
                wrap_color: selectedWrap
            })
        });
        
        const startData = await startResponse.json();
        
        if (!startResponse.ok) {
            throw new Error(startData.error || 'Failed to start image generation');
        }

        const generationId = startData.generation_id;
        if (!generationId) {
            throw new Error('Missing generation ID from API');
        }

        const imageUrl = await pollForImage(generationId);
        
        // Add to gallery
        const galleryItem = {
            id: Date.now(),
            url: imageUrl,
            flower: selectedFlower,
            timestamp: new Date().toISOString()
        };
        
        generatedImages.unshift(galleryItem);
        saveGallery();
        addToGallery(galleryItem);
        
        // Scroll to gallery
        document.getElementById('gallery').scrollIntoView({ behavior: 'smooth', block: 'start' });
        
    } catch (error) {
        showError(error.message);
    } finally {
        generateBtn.disabled = false;
        generateBtn.querySelector('.btn-text').style.display = 'block';
        generateBtn.querySelector('.btn-loader').style.display = 'none';
        stopLoadingPhrases();
    }
});

async function pollForImage(generationId) {
    const maxAttempts = 45;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const response = await apiFetch(`/api/generate?generation_id=${encodeURIComponent(generationId)}`);
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Failed while checking generation status');
        }

        if (data.status === 'complete' && data.image_url) {
            return data.image_url;
        }

        await sleep(2500);
    }

    throw new Error('Image generation timed out. Please try again.');
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function updateGenerateButton() {
    generateBtn.disabled = !selectedFlower;
}

function addToGallery(item) {
    // Hide empty message
    if (galleryEmpty) {
        galleryEmpty.style.display = 'none';
    }
    
    // Create gallery item
    const galleryItem = document.createElement('div');
    galleryItem.className = 'gallery-item';
    galleryItem.dataset.id = item.id;
    
    galleryItem.innerHTML = `
        <img src="${item.url}" alt="Generated bouquet" loading="lazy">
        <div class="gallery-item-info">
            <span class="gallery-item-flower">${item.flower}</span>
            <div class="gallery-item-actions">
                <button class="gallery-item-btn download-gallery-btn" title="Download">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7 10 12 15 17 10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                </button>
                <button class="gallery-item-btn delete-gallery-btn" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                </button>
            </div>
        </div>
    `;
    
    // Add event listeners
    const downloadBtn = galleryItem.querySelector('.download-gallery-btn');
    const deleteBtn = galleryItem.querySelector('.delete-gallery-btn');
    
    downloadBtn.addEventListener('click', () => {
        const link = document.createElement('a');
        link.href = item.url;
        link.download = `bouquet-${item.id}.jpg`;
        link.click();
    });
    
    deleteBtn.addEventListener('click', () => {
        generatedImages = generatedImages.filter(img => img.id !== item.id);
        saveGallery();
        galleryItem.remove();
        
        if (generatedImages.length === 0 && galleryEmpty) {
            galleryEmpty.style.display = 'block';
        }
    });
    
    // Insert at the beginning
    galleryGrid.insertBefore(galleryItem, galleryGrid.firstChild);
}

function loadGallery() {
    if (generatedImages.length === 0) {
        if (galleryEmpty) {
            galleryEmpty.style.display = 'block';
        }
        return;
    }
    
    if (galleryEmpty) {
        galleryEmpty.style.display = 'none';
    }
    
    generatedImages.forEach(item => {
        addToGallery(item);
    });
}

function saveGallery() {
    localStorage.setItem('generatedImages', JSON.stringify(generatedImages));
}

function showError(message) {
    errorMessage.textContent = message;
    errorMessage.style.display = 'block';
    
    setTimeout(() => {
        errorMessage.style.display = 'none';
    }, 5000);
}

function startLoadingPhrases() {
    if (!loadingPhrase) {
        return;
    }
    const pickPhrase = () => {
        const index = Math.floor(Math.random() * loadingPhrases.length);
        loadingPhrase.textContent = loadingPhrases[index];
    };
    pickPhrase();
    loadingPhrase.style.display = 'block';
    loadingTimeoutId = setTimeout(() => {
        loadingIntervalId = setInterval(pickPhrase, 2000);
    }, 1500);
}

function stopLoadingPhrases() {
    if (!loadingPhrase) {
        return;
    }
    if (loadingIntervalId) {
        clearInterval(loadingIntervalId);
        loadingIntervalId = null;
    }
    if (loadingTimeoutId) {
        clearTimeout(loadingTimeoutId);
        loadingTimeoutId = null;
    }
    loadingPhrase.style.display = 'none';
    loadingPhrase.textContent = '';
}

async function loadFlowerImages() {
    try {
        const response = await apiFetch('/api/flowers');
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || 'Failed to load flower images');
        }
        flowerCards.forEach(card => {
            const flower = card.dataset.flower;
            const img = card.querySelector('img');
            const isPlaceholder = img && img.src.includes('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
            if (img && data[flower] && isPlaceholder) {
                img.src = data[flower];
            }
        });
    } catch (error) {
        showError(error.message);
    }
}

// Smooth scroll for navigation links
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
        e.preventDefault();
        const target = document.querySelector(this.getAttribute('href'));
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    });
});

