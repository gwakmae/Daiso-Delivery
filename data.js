"use strict";

const LedgerData = (() => {
    const C = LedgerCalc;
    const STORAGE_KEY = "daiso-delivery-v1";
    let publishedState = null;
    const FIELDS = ["baemin", "coupang", "fuel", "repair", "other"];
    const own = (value, key) => Object.hasOwn(value, key);
    const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
    const validRate = value => Number.isFinite(value) && value >= 0 && value <= 1;
    const emptyState = () => ({ taxRate: 0.125, entries: {}, daiso: { startDate: "", hours: {} } });
    const emptyEdits = () => ({ entries: {}, hours: {} });

    function cleanEntry(entry) {
        if (!object(entry)) throw new Error("배달 기록 형식이 올바르지 않습니다.");

        const result = {};
        for (const field of FIELDS) {
            const value = entry[field];
            if (value === undefined || value === null || value === "") continue;

            if (!["number", "string"].includes(typeof value) || !Number.isFinite(Number(value))) {
                throw new Error(`금액이 올바르지 않습니다: ${field}`);
            }
            if (Number(value) !== 0) result[field] = Number(value);
        }

        if (typeof entry.note === "string" && entry.note.trim()) result.note = entry.note.trim();
        return Object.keys(result).length ? result : null;
    }

    function normalize(raw) {
        if (!object(raw) || !object(raw.entries)) {
            throw new Error("날짜별 entries가 들어 있는 JSON 파일을 선택해 주세요.");
        }

        const state = emptyState();
        if (own(raw, "taxRate")) {
            if (!validRate(raw.taxRate)) throw new Error("백업의 배달 세율을 확인해 주세요.");
            state.taxRate = raw.taxRate;
        }

        for (const [day, entry] of Object.entries(raw.entries)) {
            if (!C.validKey(day)) throw new Error(`올바르지 않은 배달 날짜: ${day}`);
            const cleaned = cleanEntry(entry);
            if (cleaned) state.entries[day] = cleaned;
        }

        if (own(raw, "daiso")) {
            const daiso = raw.daiso;
            if (!object(daiso) || !object(daiso.hours) ||
                (daiso.startDate !== "" && !C.validKey(daiso.startDate))) {
                throw new Error("다이소 근무 설정 형식이 올바르지 않습니다.");
            }

            state.daiso.startDate = daiso.startDate;
            for (const [day, hours] of Object.entries(daiso.hours)) {
                if (!C.validKey(day) || ![0, 1].includes(hours)) {
                    throw new Error(`올바르지 않은 다이소 근무 예외: ${day}`);
                }
                state.daiso.hours[day] = hours;
            }
        }

        return state;
    }

    function read(raw = localStorage.getItem(STORAGE_KEY)) {
        if (raw === null) return { state: emptyState(), pending: emptyEdits(), repoId: null };

        const value = JSON.parse(raw);
        if (!object(value) || !object(value.state) || !object(value.pending) ||
            !object(value.pending.entries) || !object(value.pending.hours)) {
            throw new Error("브라우저 저장 데이터가 올바르지 않습니다.");
        }
        return value;
    }

    function write(value) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
        } catch {
            throw new Error("브라우저에 저장하지 못했습니다. 저장 공간과 브라우저 설정을 확인해 주세요.");
        }
    }

    function apply(state, edits) {
        for (const [key, entry] of Object.entries(edits.entries)) {
            if (entry === null) delete state.entries[key];
            else state.entries[key] = entry;
        }
        for (const [key, hours] of Object.entries(edits.hours)) {
            if (hours === null) delete state.daiso.hours[key];
            else state.daiso.hours[key] = hours;
        }
        if (own(edits, "taxRate")) state.taxRate = edits.taxRate;
        if (own(edits, "startDate")) state.daiso.startDate = edits.startDate;
        return state;
    }

    function commit(edits) {
        const current = read();
        apply(current.state, edits);
        Object.assign(current.pending.entries, edits.entries);
        Object.assign(current.pending.hours, edits.hours);
        if (own(edits, "taxRate")) current.pending.taxRate = edits.taxRate;
        if (own(edits, "startDate")) current.pending.startDate = edits.startDate;
        write(current);
    }

    function pagesRepo() {
        const match = /^([^.]+)\.github\.io$/i.exec(location.hostname);
        if (!match) return "";

        const project = location.pathname.split("/").filter(Boolean)[0];
        const repo = project && !/^index\.html$/i.test(project)
            ? project
            : `${match[1]}.github.io`;

        return `${match[1]}/${repo}`;
    }

    async function loadPublished() {
        if (!pagesRepo()) return "skipped";

        const url = new URL("data/entries.json", document.baseURI);
        url.searchParams.set("ts", String(Date.now()));

        const response = await fetch(url, {
            cache: "no-store",
            signal: AbortSignal.timeout(7000)
        });

        if (response.status === 404) return "missing";
        if (!response.ok) throw new Error(`공개 기록 읽기 실패 (HTTP ${response.status})`);

        publishedState = normalize(await response.json());
        return "loaded";
    }

    function get() {
        const current = read();
        if (!publishedState) return current.state;

        return apply(structuredClone(publishedState), current.pending);
    }

    function saveDelivery(day, entry) {
        if (!C.validKey(day)) throw new Error("배달 날짜를 확인해 주세요.");
        const edits = emptyEdits();
        edits.entries[day] = entry === null ? null : cleanEntry(entry);
        commit(edits);
    }

    function saveStart(day) {
        if (day !== "" && !C.validKey(day)) throw new Error("근무 시작일을 확인해 주세요.");
        const edits = emptyEdits();
        edits.startDate = day;
        commit(edits);
    }

    function saveHours(day, hours) {
        if (!C.validKey(day) || ![0, 1, 2].includes(hours) ||
            C.hoursFor(get().daiso, day) === null) {
            throw new Error("이 날짜는 다이소 근무를 수정할 수 없습니다.");
        }

        const edits = emptyEdits();
        edits.hours[day] = hours === 2 ? null : hours;
        commit(edits);
    }

    function saveTax(rate) {
        if (!validRate(rate)) throw new Error("배달 예상 세율은 0~100%로 입력해 주세요.");
        const edits = emptyEdits();
        edits.taxRate = rate;
        commit(edits);
    }

    function importBackup(raw) {
        const incoming = normalize(raw);
        const edits = emptyEdits();
        edits.entries = incoming.entries;

        if (own(raw, "taxRate")) edits.taxRate = incoming.taxRate;
        if (own(raw, "daiso")) {
            edits.startDate = incoming.daiso.startDate;
            edits.hours = incoming.daiso.hours;
        }

        commit(edits);
        return Object.keys(edits.entries).length;
    }

    function encode(text) {
        let binary = "";
        for (const byte of new TextEncoder().encode(text)) {
            binary += String.fromCharCode(byte);
        }
        return btoa(binary);
    }

    function decode(text) {
        const bytes = Uint8Array.from(atob(text.replace(/\s/g, "")), char => char.charCodeAt(0));
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }

    async function sync(repository, token) {
        if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
            [".", ".."].includes(repository.split("/")[1]) || !token) {
            throw new Error("저장소 이름은 소유자/저장소 형식으로 입력하고 토큰을 확인해 주세요.");
        }

        const snapshot = localStorage.getItem(STORAGE_KEY);
        const current = read(snapshot);
        const base = `https://api.github.com/repos/${repository.split("/").map(encodeURIComponent).join("/")}`;

        function request(url, payload = null) {
            const headers = {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${token}`
            };

            if (payload) headers["Content-Type"] = "application/json";

            return fetch(url, {
                method: payload ? "PUT" : "GET",
                body: payload ? JSON.stringify(payload) : undefined,
                headers,
                cache: "no-store",
                redirect: "error"
            });
        }

        function checkSnapshot() {
            if (localStorage.getItem(STORAGE_KEY) !== snapshot) {
                throw new Error("다른 탭에서 기록이 바뀌었습니다. 로컬 기록을 유지했으니 다시 동기화해 주세요.");
            }
        }

        const metaResponse = await request(base);
        if (!metaResponse.ok) throw new Error(`저장소 확인 실패 (HTTP ${metaResponse.status}).`);

        const meta = await metaResponse.json();
        if (!Number.isInteger(meta.id) || typeof meta.full_name !== "string") {
            throw new Error("GitHub 저장소 정보를 확인할 수 없습니다.");
        }

        if (meta.full_name.toLowerCase() === "gwakmae/deliverywrite") {
            throw new Error("기존 DeliveryWrite는 가져오기 전용입니다. 새 다이소+배달 일지 저장소를 입력해 주세요.");
        }

        const siteRepo = pagesRepo();
        if (siteRepo && siteRepo.toLowerCase() !== meta.full_name.toLowerCase()) {
            throw new Error(`이 사이트에서 기록을 읽는 저장소와 같아야 합니다. ${siteRepo}를 입력해 주세요.`);
        }
        if (current.repoId !== null && current.repoId !== meta.id) {
            throw new Error("이 브라우저의 기록은 이미 다른 저장소에 연결되어 있습니다.");
        }

        const endpoint = `${base}/contents/data/entries.json`;
        const response = await request(endpoint);
        let remote = emptyState();
        let sha = null;

        if (response.ok) {
            const file = await response.json();
            if (file.type !== "file" || file.encoding !== "base64" ||
                typeof file.sha !== "string" || typeof file.content !== "string") {
                throw new Error("원격 기록 파일 형식을 확인해 주세요.");
            }
            remote = normalize(JSON.parse(decode(file.content)));
            sha = file.sha;
        } else if (response.status !== 404) {
            throw new Error(`원격 파일 확인 실패 (HTTP ${response.status}).`);
        }

        const edits = current.pending;
        const changed = Object.keys(edits.entries).length > 0 ||
            Object.keys(edits.hours).length > 0 ||
            own(edits, "taxRate") || own(edits, "startDate");

        if (!sha && !changed) {
            throw new Error("동기화할 기록이 없습니다. 먼저 기록을 저장하거나 백업을 가져오세요.");
        }

        const merged = apply(remote, edits);
        checkSnapshot();

        if (changed) {
            const payload = {
                message: "data: 다이소+배달 일지 동기화",
                content: encode(JSON.stringify(merged, null, 2) + "\n")
            };

            if (sha) payload.sha = sha;

            const saved = await request(endpoint, payload);
            if (!saved.ok) {
                throw new Error(saved.status === 409
                    ? "다른 기기에서 기록을 변경했습니다. 다시 동기화해 주세요."
                    : `원격 파일 저장 실패 (HTTP ${saved.status}). 저장소 권한과 기본 브랜치를 확인해 주세요.`);
            }
        }

        checkSnapshot();
        write({ state: merged, pending: emptyEdits(), repoId: meta.id });
        if (siteRepo) publishedState = merged;
    }

    return Object.freeze({
        get, cleanEntry, saveDelivery, saveStart, saveHours, saveTax, importBackup, sync,
        pagesRepo, loadPublished
    });
})();
