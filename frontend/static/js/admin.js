const state = {
    user: null,
    sections: [],
    selectedSectionId: null,
    cards: [],
};

const cycleSizeInput = document.getElementById("cycle-size");
const saveSettingsButton = document.getElementById("save-settings-button");

const newSectionTitleInput = document.getElementById("new-section-title");
const newSectionShuffleInputs = document.querySelectorAll("input[name=\"new-section-shuffle\"]");
const createSectionButton = document.getElementById("create-section-button");
const editSectionSelect = document.getElementById("edit-section-select");
const editSectionTitleInput = document.getElementById("edit-section-title");
const editSectionShuffleInputs = document.querySelectorAll("input[name=\"edit-section-shuffle\"]");
const saveSectionButton = document.getElementById("save-section-button");

const cardsSectionSelect = document.getElementById("cards-section-select");
const refreshCardsButton = document.getElementById("refresh-cards-button");
const deleteSelectedButton = document.getElementById("delete-selected-button");
const cardsTableBody = document.getElementById("cards-table-body");

const uploadForm = document.getElementById("upload-form");
const uploadSectionSelect = document.getElementById("upload-section-select");
const uploadFileInput = document.getElementById("upload-file");
const uploadFrenchInput = document.getElementById("upload-french");
const uploadRussianInput = document.getElementById("upload-russian");
const uploadButton = document.getElementById("upload-button");

const logoutButton = document.getElementById("logout-button");
const adminMessage = document.getElementById("admin-message");
const audioCacheVersion = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function apiFetch(url, options = {}) {
    const response = await fetch(url, {
        credentials: "include",
        ...options,
    });

    if (response.status === 401) {
        window.location.href = "/index.html";
        throw new Error("Unauthorized");
    }

    if (response.status === 403) {
        window.location.href = "/index.html";
        throw new Error("Forbidden");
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

function showMessage(text, isError = false) {
    adminMessage.textContent = text;
    adminMessage.classList.toggle("error", isError);
}

function clearMessage() {
    showMessage("", false);
}

function parsePhrasesFromFilename(filename) {
    const dotIndex = filename.lastIndexOf(".");
    const stem = dotIndex >= 0 ? filename.slice(0, dotIndex) : filename;

    const separator = "--";
    const separatorIndex = stem.indexOf(separator);
    if (separatorIndex < 0) {
        return { french: null, russian: null };
    }

    const frenchRaw = stem.slice(0, separatorIndex);
    const russianRaw = stem.slice(separatorIndex + separator.length);

    const french = frenchRaw.replaceAll("_", " ").trim();
    const russian = russianRaw.replaceAll("_", " ").trim();

    if (!french || !russian) {
        return { french: null, russian: null };
    }

    return { french, russian };
}

function renderSectionsSelects() {
    cardsSectionSelect.replaceChildren();
    uploadSectionSelect.replaceChildren();
    editSectionSelect.replaceChildren();

    if (!state.sections.length) {
        const emptyOption = document.createElement("option");
        emptyOption.value = "";
        emptyOption.textContent = "Нет разделов";
        cardsSectionSelect.append(emptyOption.cloneNode(true));
        uploadSectionSelect.append(emptyOption);
        editSectionSelect.append(emptyOption.cloneNode(true));
        cardsSectionSelect.disabled = true;
        uploadSectionSelect.disabled = true;
        editSectionSelect.disabled = true;
        saveSectionButton.disabled = true;
        return;
    }

    cardsSectionSelect.disabled = false;
    uploadSectionSelect.disabled = false;
    editSectionSelect.disabled = false;
    saveSectionButton.disabled = false;

    state.sections.forEach((section) => {
        const option1 = document.createElement("option");
        option1.value = String(section.id);
        option1.textContent = `${section.title} (${section.total_cards})`;
        cardsSectionSelect.append(option1);

        const option2 = document.createElement("option");
        option2.value = String(section.id);
        option2.textContent = section.title;
        uploadSectionSelect.append(option2);

        const option3 = document.createElement("option");
        option3.value = String(section.id);
        option3.textContent = section.title;
        editSectionSelect.append(option3);
    });

    if (!state.selectedSectionId || !state.sections.some((section) => section.id === state.selectedSectionId)) {
        state.selectedSectionId = state.sections[0].id;
    }

    cardsSectionSelect.value = String(state.selectedSectionId);
    uploadSectionSelect.value = String(state.selectedSectionId);
    editSectionSelect.value = String(state.selectedSectionId);
    syncEditSectionForm();
}

function syncEditSectionForm() {
    const section = state.sections.find((item) => item.id === Number(editSectionSelect.value || state.selectedSectionId));
    editSectionTitleInput.value = section?.title ?? "";
    const shuffle = Array.from(editSectionShuffleInputs).find((input) => Number(input.value) === (section?.shuffle_enabled ?? 1));
    if (shuffle) shuffle.checked = true;
}

async function loadSections() {
    const sections = await apiFetch("/api/sections");
    state.sections = sections;
    renderSectionsSelects();
}

function renderCardsTable() {
    cardsTableBody.replaceChildren();

    if (!state.cards.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.textContent = "В выбранном разделе нет карточек";
        row.append(cell);
        cardsTableBody.append(row);
        return;
    }

    state.cards.forEach((card) => {
        const row = document.createElement("tr");

        const checkboxCell = document.createElement("td");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.cardId = String(card.id);
        checkboxCell.append(checkbox);

        const idCell = document.createElement("td");
        idCell.textContent = String(card.id);

        const frenchCell = document.createElement("td");
        frenchCell.textContent = card.french_text;

        const russianCell = document.createElement("td");
        russianCell.textContent = card.russian_text;

        const fileCell = document.createElement("td");
        fileCell.textContent = card.audio_filename;

        const audioCell = document.createElement("td");
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.preload = "none";
        audio.className = "audio-preview";
        audio.src = `/media/${encodeURIComponent(card.audio_filename)}?v=${audioCacheVersion}`;
        audioCell.append(audio);

        row.append(checkboxCell, idCell, frenchCell, russianCell, fileCell, audioCell);
        cardsTableBody.append(row);
    });
}

async function loadCardsForSelectedSection() {
    const sectionId = state.selectedSectionId;
    state.cards = [];
    renderCardsTable();
    if (!sectionId) {
        return;
    }

    const cards = await apiFetch(`/api/admin/cards?section_id=${sectionId}`);
    if (state.selectedSectionId === sectionId) {
        state.cards = cards;
        renderCardsTable();
    }
}

async function loadSettings() {
    const settings = await apiFetch("/api/admin/settings");
    cycleSizeInput.value = String(settings.cycle_size);
}

async function saveSettings() {
    const cycleSize = Number(cycleSizeInput.value);
    if (!Number.isInteger(cycleSize) || cycleSize < 1 || cycleSize > 1000) {
        showMessage("Введите корректный cycle_size (1-1000)", true);
        return;
    }

    saveSettingsButton.disabled = true;
    clearMessage();

    try {
        const payload = await apiFetch("/api/admin/settings", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cycle_size: cycleSize }),
        });
        cycleSizeInput.value = String(payload.cycle_size);
        showMessage("Настройки сохранены");
    } catch (error) {
        showMessage(error.message || "Ошибка сохранения настроек", true);
    } finally {
        saveSettingsButton.disabled = false;
    }
}

async function createSection() {
    const title = newSectionTitleInput.value.trim();
    const selectedShuffle = Array.from(newSectionShuffleInputs).find((input) => input.checked);
    const shuffleEnabled = Number(selectedShuffle?.value ?? 1);

    if (!title) {
        showMessage("Введите название нового раздела", true);
        return;
    }
    if (![0, 1].includes(shuffleEnabled)) {
        showMessage("Выберите режим перемешивания", true);
        return;
    }

    createSectionButton.disabled = true;
    clearMessage();

    try {
        await apiFetch("/api/admin/sections", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, shuffle_enabled: shuffleEnabled }),
        });

        newSectionTitleInput.value = "";
        await loadSections();
        await loadCardsForSelectedSection();
        showMessage("Раздел создан");
    } catch (error) {
        showMessage(error.message || "Ошибка создания раздела", true);
    } finally {
        createSectionButton.disabled = false;
    }
}

async function saveSection() {
    const sectionId = Number(editSectionSelect.value);
    const title = editSectionTitleInput.value.trim();
    const selectedShuffle = Array.from(editSectionShuffleInputs).find((input) => input.checked);
    const shuffleEnabled = Number(selectedShuffle?.value ?? 1);
    if (!sectionId || !title) {
        showMessage("Выберите раздел и введите его название", true);
        return;
    }
    saveSectionButton.disabled = true;
    try {
        const updated = await apiFetch(`/api/admin/sections/${sectionId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, shuffle_enabled: shuffleEnabled }),
        });
        state.selectedSectionId = sectionId;
        await loadSections();
        await loadCardsForSelectedSection();
        showMessage(`Раздел «${updated.title}» сохранён`);
    } catch (error) {
        showMessage(error.message || "Ошибка изменения раздела", true);
    } finally {
        saveSectionButton.disabled = state.sections.length === 0;
    }
}

function getSelectedCardIds() {
    const checkboxes = cardsTableBody.querySelectorAll("input[type='checkbox'][data-card-id]:checked");
    return Array.from(checkboxes, (checkbox) => Number(checkbox.dataset.cardId));
}

async function deleteSelectedCards() {
    const cardIds = getSelectedCardIds();

    if (!cardIds.length) {
        showMessage("Выберите карточки для удаления", true);
        return;
    }

    const confirmed = window.confirm(`Удалить выбранные карточки (${cardIds.length})?`);
    if (!confirmed) {
        return;
    }

    deleteSelectedButton.disabled = true;
    clearMessage();

    try {
        const response = await apiFetch("/api/admin/cards", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ card_ids: cardIds }),
        });

        await loadSections();
        await loadCardsForSelectedSection();
        showMessage(`Удалено карточек: ${response.deleted_count}`);
    } catch (error) {
        showMessage(error.message || "Ошибка удаления карточек", true);
    } finally {
        deleteSelectedButton.disabled = false;
    }
}

async function uploadCard(event) {
    event.preventDefault();

    const sectionId = Number(uploadSectionSelect.value);
    const file = uploadFileInput.files?.[0] ?? null;
    const frenchText = uploadFrenchInput.value.trim();
    const russianText = uploadRussianInput.value.trim();

    if (!sectionId) {
        showMessage("Выберите раздел для загрузки", true);
        return;
    }

    if (!file) {
        showMessage("Выберите MP3 файл", true);
        return;
    }

    if (!file.name.toLowerCase().endsWith(".mp3")) {
        showMessage("Допускаются только .mp3 файлы", true);
        return;
    }

    uploadButton.disabled = true;
    clearMessage();

    try {
        const formData = new FormData();
        formData.append("section_id", String(sectionId));

        if (frenchText) {
            formData.append("french_text", frenchText);
        }

        if (russianText) {
            formData.append("russian_text", russianText);
        }

        formData.append("file", file);

        await apiFetch("/api/admin/cards", {
            method: "POST",
            body: formData,
        });

        uploadFileInput.value = "";
        uploadFrenchInput.value = "";
        uploadRussianInput.value = "";

        state.selectedSectionId = sectionId;
        cardsSectionSelect.value = String(sectionId);

        await loadSections();
        await loadCardsForSelectedSection();
        showMessage("Карточка загружена");
    } catch (error) {
        showMessage(error.message || "Ошибка загрузки карточки", true);
    } finally {
        uploadButton.disabled = false;
    }
}

function setupAutoFillFromFilename() {
    uploadFileInput.addEventListener("change", () => {
        const file = uploadFileInput.files?.[0] ?? null;
        if (!file) {
            return;
        }

        const parsed = parsePhrasesFromFilename(file.name);
        if (parsed.french && !uploadFrenchInput.value.trim()) {
            uploadFrenchInput.value = parsed.french;
        }

        if (parsed.russian && !uploadRussianInput.value.trim()) {
            uploadRussianInput.value = parsed.russian;
        }
    });
}

async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/index.html";
}

async function checkAdminAccess() {
    const me = await apiFetch("/api/auth/me");
    state.user = me;

    if (me.is_admin !== 1) {
        window.location.href = "/index.html";
        throw new Error("Admin required");
    }
}

function bindEvents() {
    saveSettingsButton.addEventListener("click", saveSettings);
    createSectionButton.addEventListener("click", createSection);
    saveSectionButton.addEventListener("click", saveSection);
    editSectionSelect.addEventListener("change", syncEditSectionForm);
    refreshCardsButton.addEventListener("click", loadCardsForSelectedSection);
    deleteSelectedButton.addEventListener("click", deleteSelectedCards);
    logoutButton.addEventListener("click", logout);
    uploadForm.addEventListener("submit", uploadCard);

    cardsSectionSelect.addEventListener("change", async (event) => {
        state.selectedSectionId = Number(event.target.value);
        uploadSectionSelect.value = String(state.selectedSectionId);
        await loadCardsForSelectedSection();
    });

    uploadSectionSelect.addEventListener("change", async (event) => {
        state.selectedSectionId = Number(event.target.value);
        cardsSectionSelect.value = String(state.selectedSectionId);
        try {
            await loadCardsForSelectedSection();
        } catch (error) {
            showMessage(error.message || "Ошибка загрузки карточек", true);
        }
    });

    setupAutoFillFromFilename();
}

async function init() {
    try {
        await checkAdminAccess();
        bindEvents();
        await loadSettings();
        await loadSections();
        await loadCardsForSelectedSection();
        clearMessage();
    } catch (error) {
        if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
            showMessage(error.message || "Ошибка загрузки админки", true);
        }
    }
}

init();

