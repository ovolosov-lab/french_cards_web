const state = {
    user: null,
    sections: [],
    sectionId: null,
    cards: [],
    currentIndex: 0,
};

const authSection = document.getElementById("auth-section");
const appSection = document.getElementById("app-section");
const authMessage = document.getElementById("auth-message");
const appMessage = document.getElementById("app-message");
const adminLink = document.getElementById("admin-link");
const sectionSelect = document.getElementById("section-select");
const progressInfo = document.getElementById("progress-info");
const logoutButton = document.getElementById("logout-button");

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const tabButtons = document.querySelectorAll(".tab-button");

const cardElement = document.getElementById("card");
const cardScene = document.getElementById("card-scene");
const frontTextElement = document.getElementById("front-text");
const backTextElement = document.getElementById("back-text");
const russianFirstInput = document.getElementById("russian-first");

const prevButton = document.getElementById("prev-button");
const nextButton = document.getElementById("next-button");
const playButton = document.getElementById("play-button");
const archiveButton = document.getElementById("archive-button");
const resetButton = document.getElementById("reset-button");

const player = new Audio();
player.preload = "auto";
const preloadAudio = new Audio();
preloadAudio.preload = "auto";

const audioCacheVersion = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
let pointerStart = null;
let suppressClick = false;
let poolRequestVersion = 0;
let archiveInFlight = false;

const SWIPE_THRESHOLD = 44;

async function apiFetch(url, options = {}) {
    const response = await fetch(url, {
        credentials: "include",
        ...options,
    });

    if (response.status === 401) {
        showAuth("Сессия истекла. Войдите снова.", true);
        throw new Error("Unauthorized");
    }

    if (!response.ok) {
        const detail = await readErrorDetail(response);
        throw new Error(detail || `HTTP ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
        return null;
    }

    return response.json();
}

async function readErrorDetail(response) {
    try {
        const payload = await response.json();
        if (typeof payload?.detail === "string") {
            return payload.detail;
        }
    } catch (error) {
        return null;
    }

    return null;
}

function showMessage(element, text, isError = false) {
    element.textContent = text;
    element.classList.toggle("error", isError);
}

function clearMessage(element) {
    showMessage(element, "", false);
}

function showAuth(message = "", isError = false) {
    poolRequestVersion += 1;
    authSection.classList.remove("hidden");
    appSection.classList.add("hidden");
    state.user = null;
    state.cards = [];
    state.currentIndex = 0;
    renderCard();

    if (message) {
        showMessage(authMessage, message, isError);
    } else {
        clearMessage(authMessage);
    }
}

function showApp() {
    authSection.classList.add("hidden");
    appSection.classList.remove("hidden");
    clearMessage(authMessage);
}

function setAuthTab(tab) {
    const isLogin = tab === "login";
    loginForm.classList.toggle("hidden", !isLogin);
    registerForm.classList.toggle("hidden", isLogin);

    tabButtons.forEach((button) => {
        const active = button.dataset.tab === tab;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", active ? "true" : "false");
    });

    clearMessage(authMessage);
}

function resetFlip() {
    cardElement.classList.remove("is-flipped");
}

function getCurrentCard() {
    return state.cards[state.currentIndex] ?? null;
}

function getAudioUrl(card) {
    return `/media/${encodeURIComponent(card.audio_filename)}?v=${audioCacheVersion}`;
}

function preloadNextCardAudio() {
    if (!state.cards.length) {
        preloadAudio.removeAttribute("src");
        preloadAudio.load();
        return;
    }

    const nextIndex = (state.currentIndex + 1) % state.cards.length;
    const nextCard = state.cards[nextIndex];
    preloadAudio.src = getAudioUrl(nextCard);
    preloadAudio.load();
}

function renderCard() {
    const card = getCurrentCard();

    if (!card) {
        player.pause();
        preloadNextCardAudio();
        resetFlip();
        frontTextElement.textContent = "В этом разделе нет доступных карточек";
        backTextElement.textContent = "";
        progressInfo.textContent = "0 / 0";
        updateControlsAvailability();
        return;
    }

    frontTextElement.textContent = russianFirstInput.checked ? card.russian_text : card.french_text;
    backTextElement.textContent = russianFirstInput.checked ? card.french_text : card.russian_text;
    progressInfo.textContent = `${state.currentIndex + 1} / ${state.cards.length}`;
    resetFlip();
    preloadNextCardAudio();
    updateControlsAvailability();
}

function updateControlsAvailability() {
    const hasCards = state.cards.length > 0;
    prevButton.disabled = !hasCards;
    nextButton.disabled = !hasCards;
    playButton.disabled = !hasCards;
    archiveButton.disabled = !hasCards || archiveInFlight;
}

function updateAdminLinkVisibility() {
    if (state.user?.is_admin === 1) {
        adminLink.classList.remove("hidden");
    } else {
        adminLink.classList.add("hidden");
    }
}

function updateSectionSelect() {
    sectionSelect.replaceChildren();

    if (!state.sections.length) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Нет разделов";
        sectionSelect.append(option);
        sectionSelect.disabled = true;
        return;
    }

    sectionSelect.disabled = false;
    state.sections.forEach((section) => {
        const option = document.createElement("option");
        option.value = String(section.id);
        option.textContent = `${section.title} (${section.archived_cards}/${section.total_cards})`;
        sectionSelect.append(option);
    });

    if (state.sectionId === null || !state.sections.some((section) => section.id === state.sectionId)) {
        state.sectionId = state.sections[0].id;
    }

    sectionSelect.value = String(state.sectionId);
}

async function loadSections() {
    state.sections = await apiFetch("/api/sections");
    updateSectionSelect();

    if (!state.sections.length) {
        state.cards = [];
        state.currentIndex = 0;
        renderCard();
        return;
    }

    await loadPoolForCurrentSection();
}

async function refreshSectionsMetadata() {
    state.sections = await apiFetch("/api/sections");
    updateSectionSelect();
}

async function loadPoolForCurrentSection() {
    const requestVersion = ++poolRequestVersion;
    const sectionId = state.sectionId;
    state.cards = [];
    state.currentIndex = 0;
    renderCard();

    if (!sectionId) {
        return;
    }

    const payload = await apiFetch(`/api/sections/${sectionId}/pool`);
    if (requestVersion !== poolRequestVersion || state.sectionId !== sectionId) {
        return;
    }
    state.cards = payload.cards ?? [];
    state.currentIndex = 0;
    renderCard();
    if (state.cards.length && shouldAutoplayCurrentCard()) {
        playCurrentCard(true);
    }

    if (!state.cards.length) {
        showMessage(appMessage, "Все карточки раздела уже в архиве. Сбросьте прогресс.");
    } else {
        clearMessage(appMessage);
    }
}

function shouldAutoplayCurrentCard() {
    return !russianFirstInput.checked;
}

async function playCurrentCard(silent = false) {
    const card = getCurrentCard();
    if (!card) {
        return;
    }

    player.pause();
    player.currentTime = 0;
    player.src = getAudioUrl(card);

    try {
        await player.play();
    } catch (error) {
        if (!silent && error.name !== "AbortError") {
            showMessage(appMessage, "Не удалось воспроизвести аудио. Повторите попытку.", true);
        }
    }
}

function animateNextTransition() {
    cardScene.classList.remove("is-changing");
    void cardScene.offsetWidth;
    cardScene.classList.add("is-changing");
}

function changeCard(step) {
    if (!state.cards.length) {
        return;
    }

    const nextIndex = (state.currentIndex + step + state.cards.length) % state.cards.length;
    state.currentIndex = nextIndex;
    animateNextTransition();
    renderCard();
    if (shouldAutoplayCurrentCard()) {
        playCurrentCard();
    }
}

async function archiveCurrentCard() {
    const card = getCurrentCard();
    if (!card || archiveInFlight) {
        return;
    }

    const sectionId = state.sectionId;
    archiveInFlight = true;
    updateControlsAvailability();
    clearMessage(appMessage);

    try {
        const excludeIds = state.cards.map((item) => item.id);
        const response = await apiFetch(`/api/cards/${card.id}/archive`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ exclude_ids: excludeIds }),
        });

        if (state.sectionId !== sectionId) {
            return;
        }

        const indexToReplace = state.cards.findIndex((item) => item.id === card.id);
        if (indexToReplace < 0) {
            return;
        }
        const wasCurrent = indexToReplace === state.currentIndex;
        if (response.new_card) {
            state.cards[indexToReplace] = response.new_card;
            if (wasCurrent) {
                player.pause();
                renderCard();
                if (shouldAutoplayCurrentCard()) {
                    await playCurrentCard();
                }
            } else {
                preloadNextCardAudio();
            }
            showMessage(appMessage, "Карточка отправлена в архив.");
        } else {
            state.cards.splice(indexToReplace, 1);
            if (indexToReplace < state.currentIndex) {
                state.currentIndex -= 1;
            } else if (state.currentIndex >= state.cards.length) {
                state.currentIndex = Math.max(0, state.cards.length - 1);
            }
            if (wasCurrent) {
                player.pause();
                renderCard();
                if (shouldAutoplayCurrentCard()) {
                    await playCurrentCard();
                }
            } else {
                progressInfo.textContent = `${state.currentIndex + 1} / ${state.cards.length}`;
                preloadNextCardAudio();
            }
            showMessage(appMessage, "Карточка архивирована. Новых карточек не осталось.");
        }

        await refreshSectionsMetadata();
    } catch (error) {
        showMessage(appMessage, error.message || "Ошибка архивации карточки.", true);
    } finally {
        archiveInFlight = false;
        updateControlsAvailability();
    }
}

async function resetSectionProgress() {
    if (!state.sectionId) {
        return;
    }

    resetButton.disabled = true;
    clearMessage(appMessage);

    try {
        const payload = await apiFetch(`/api/sections/${state.sectionId}/reset`, {
            method: "POST",
        });
        showMessage(appMessage, `Прогресс раздела сброшен (${payload.reset_count}).`);
        await loadSections();
    } catch (error) {
        showMessage(appMessage, error.message || "Ошибка сброса прогресса.", true);
    } finally {
        resetButton.disabled = false;
    }
}

async function login(credentials) {
    return apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
    });
}

async function register(credentials) {
    return apiFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
    });
}

async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    showAuth("Вы вышли из системы.");
}

async function tryRestoreSession() {
    try {
        state.user = await apiFetch("/api/auth/me");
        updateAdminLinkVisibility();
        showApp();
        await loadSections();
    } catch (error) {
        showAuth();
    }
}

function initAuthHandlers() {
    tabButtons.forEach((button) => {
        button.addEventListener("click", () => {
            setAuthTab(button.dataset.tab);
        });
    });

    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage(authMessage);

        const formData = new FormData(loginForm);
        const loginValue = String(formData.get("login") || "").trim();
        const passwordValue = String(formData.get("password") || "");

        try {
            state.user = await login({ login: loginValue, password: passwordValue });
            updateAdminLinkVisibility();
            showApp();
            await loadSections();
            clearMessage(appMessage);
        } catch (error) {
            showMessage(authMessage, error.message || "Ошибка входа.", true);
        }
    });

    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage(authMessage);

        const formData = new FormData(registerForm);
        const loginValue = String(formData.get("login") || "").trim();
        const passwordValue = String(formData.get("password") || "");

        try {
            await register({ login: loginValue, password: passwordValue });
            setAuthTab("login");
            showMessage(authMessage, "Регистрация успешна. Теперь выполните вход.");
            loginForm.querySelector("#login-username").value = loginValue;
        } catch (error) {
            showMessage(authMessage, error.message || "Ошибка регистрации.", true);
        }
    });
}

function initAppHandlers() {
    logoutButton.addEventListener("click", async () => {
        try {
            await logout();
        } catch (error) {
            showMessage(appMessage, error.message || "Ошибка выхода.", true);
        }
    });

    sectionSelect.addEventListener("change", async (event) => {
        try {
            state.sectionId = Number(event.target.value);
            await loadPoolForCurrentSection();
        } catch (error) {
            showMessage(appMessage, error.message || "Не удалось загрузить раздел.", true);
        }
    });

    cardElement.addEventListener("click", () => {
        if (suppressClick) {
            suppressClick = false;
            return;
        }
        if (!state.cards.length) {
            return;
        }
        cardElement.classList.toggle("is-flipped");
    });

    cardElement.addEventListener("keydown", (event) => {
        if (state.cards.length && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            cardElement.classList.toggle("is-flipped");
        }
    });

    prevButton.addEventListener("click", () => changeCard(-1));

    nextButton.addEventListener("click", () => changeCard(1));

    russianFirstInput.addEventListener("change", renderCard);

    playButton.addEventListener("click", async () => {
        await playCurrentCard();
    });

    archiveButton.addEventListener("click", async () => {
        await archiveCurrentCard();
    });

    resetButton.addEventListener("click", async () => {
        await resetSectionProgress();
    });

    cardElement.addEventListener("pointerdown", (event) => {
        if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) {
            return;
        }
        pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
        cardElement.setPointerCapture(event.pointerId);
    });

    cardElement.addEventListener("pointerup", (event) => {
        if (!pointerStart || pointerStart.id !== event.pointerId) {
            return;
        }
        const deltaX = event.clientX - pointerStart.x;
        const deltaY = event.clientY - pointerStart.y;
        pointerStart = null;

        if (Math.abs(deltaX) < SWIPE_THRESHOLD || Math.abs(deltaX) <= Math.abs(deltaY)) {
            return;
        }

        suppressClick = true;
        window.setTimeout(() => { suppressClick = false; }, 0);
        changeCard(deltaX > 0 ? -1 : 1);
    });

    cardElement.addEventListener("pointercancel", () => { pointerStart = null; });
}

function init() {
    setAuthTab("login");
    initAuthHandlers();
    initAppHandlers();
    updateControlsAvailability();
    tryRestoreSession();
}

init();

