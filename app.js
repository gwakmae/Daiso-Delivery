"use strict";

(() => {
    const C = LedgerCalc;
    const D = LedgerData;
    const main = document.querySelector("#main");
    const status = document.querySelector("#status");
    const tabs = document.querySelectorAll("[data-view]");
    const fields = [
        ["baemin", "배민 수입"],
        ["coupang", "쿠팡 수입"],
        ["fuel", "주유비"],
        ["repair", "오토바이 수리비"],
        ["other", "기타 지출"]
    ];

    let view = "day";
    let selected = new Date();
    let month = new Date(selected.getFullYear(), selected.getMonth(), 1);
    let repository = D.pagesRepo();
    const GITHUB_TOKEN_KEY = "daiso-delivery-github-token-v1";

    function getSavedGitHubToken() {
        try {
            const raw = localStorage.getItem(GITHUB_TOKEN_KEY);
            const saved = raw ? JSON.parse(raw) : null;

            if (typeof saved?.repo !== "string" ||
                typeof saved?.token !== "string" || !saved.token.trim()) {
                return null;
            }

            return saved;
        } catch {
            return null;
        }
    }

    function sameGitHubRepo(a, b) {
        return a.toLowerCase() === b.toLowerCase();
    }

    const byId = id => document.getElementById(id);
    const tell = message => { status.textContent = message; };
    const html = value => String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
    const won = (value, digits = 0) =>
        (digits === 0 ? Math.round(value) : value)
            .toLocaleString("ko-KR", { maximumFractionDigits: digits }) + "원";

    function row(label, value, total = false) {
        return `<div class="calc-row${total ? " total" : ""}">
            <span>${label}</span><strong>${value}</strong>
        </div>`;
    }

    function moneyInput([id, label], entry) {
        return `<label>${label}
            <input type="number" name="${id}" step="any" inputmode="decimal"
                placeholder="0" value="${html(entry?.[id])}">
        </label>`;
    }

    function dayNav(title, previous, next) {
        return `<div class="date-nav">
            <button type="button" id="prev" class="secondary" aria-label="${previous}">‹</button>
            <h1>${title}</h1>
            <button type="button" id="next" class="secondary" aria-label="${next}">›</button>
        </div>`;
    }

    function bindNav(move) {
        byId("prev").addEventListener("click", () => move(-1));
        byId("next").addEventListener("click", () => move(1));
    }

    function show(next) {
        view = next;
        tell("");
        render();
        window.scrollTo(0, 0);
    }

    function render() {
        for (const tab of tabs) {
            if (tab.dataset.view === view) tab.setAttribute("aria-current", "page");
            else tab.removeAttribute("aria-current");
        }

        const state = D.get();

        if (view === "day") renderDay(state);
        else if (view === "month") renderMonth(state);
        else renderSettings(state);
    }

    function renderDay(state, draft = null, expensesOpen = false) {
        const key = C.key(selected);
        const entry = state.entries[key];
        const formValue = draft ?? entry;
        const hours = C.hoursFor(state.daiso, key);
        const pay = C.daisoPay(hours);
        const label = hours === null
            ? (selected.getDay() === 0 ? "일요일 휴무" : "미반영")
            : (hours === 0 ? "결근" : `${hours}시간 · ${won(pay.net)}`);

        main.innerHTML = `
            <section class="panel">
                ${dayNav(`${key} (${C.weekday(selected)})`, "전날", "다음 날")}
                <button type="button" id="today" class="secondary today">오늘로 이동</button>
            </section>

            <section class="panel">
                <h2>배달 기록</h2>
                <form id="delivery-form">
                    <div class="fields">
                        ${fields.slice(0, 2).map(field => moneyInput(field, formValue)).join("")}
                    </div>
                    <details id="expenses" ${expensesOpen ? "open" : ""}>
                        <summary>지출 · 메모 <span id="expense-hint"></span></summary>
                        <div class="fold-body fields">
                            ${fields.slice(2).map(field => moneyInput(field, formValue)).join("")}
                            <label>메모
                                <input name="note" value="${html(formValue?.note)}">
                            </label>
                        </div>
                    </details>
                    <div class="actions">
                        <button type="submit">배달 기록 저장</button>
                        ${entry ? `<button type="button" class="danger" id="delete-delivery">
                            배달 기록 삭제</button>` : ""}
                    </div>
                </form>
            </section>

            <section class="panel">
                <details>
                    <summary>다이소 근무 · 수정 <span>${label}</span></summary>
                    <div class="fold-body">
                        <p class="hint">월~토 06:00~08:00 · 시급 10,320원 · 고용보험 0.9%</p>
                        ${hours === null ? `
                            <p class="hint">${state.daiso.startDate
                                ? "근무 시작일부터 오늘까지 월~토만 반영합니다."
                                : "설정에서 다이소 근무 시작일을 먼저 등록하세요."}</p>
                        ` : `
                            <form id="daiso-form">
                                <label>이 날의 근무 시간
                                    <select name="hours">
                                        <option value="2"${hours === 2 ? " selected" : ""}>기본 2시간</option>
                                        <option value="1"${hours === 1 ? " selected" : ""}>1시간 근무</option>
                                        <option value="0"${hours === 0 ? " selected" : ""}>결근 (0시간)</option>
                                    </select>
                                </label>
                                <div class="actions"><button type="submit">다이소 근무 저장</button></div>
                            </form>`}
                    </div>
                </details>
            </section>

            <section class="panel">
                <h2>하루 계산</h2>
                <div id="preview"></div>
                <p class="hint">월별 기록에는 저장한 배달 입력만 반영됩니다.</p>
            </section>`;

        const form = byId("delivery-form");
        const readForm = () => Object.fromEntries(new FormData(form));

        function preview() {
            const delivery = C.delivery(readForm(), state.taxRate);
            byId("expense-hint").textContent = delivery.expense ? won(delivery.expense, 2) : "";
            byId("preview").innerHTML =
                row("배달 총수입", won(delivery.gross, 2)) +
                row("배달 예상 세금", won(delivery.tax, 2)) +
                row("배달 지출", won(delivery.expense, 2)) +
                row("배달 순수익", won(delivery.net)) +
                row("다이소 세전 급여", won(pay.gross)) +
                row("다이소 고용보험", won(pay.insurance, 2)) +
                row("다이소 예상 실수령", won(pay.net)) +
                row("합산 예상 실수령", won(delivery.net + pay.net), true);
        }

        function move(date) {
            selected = date;
            tell("");
            render();
        }

        bindNav(offset => {
            const date = new Date(selected);
            date.setDate(date.getDate() + offset);
            move(date);
        });

        byId("today").addEventListener("click", () => move(new Date()));
        form.addEventListener("input", preview);

        form.addEventListener("submit", async event => {
            event.preventDefault();

            let cleaned;

            try {
                cleaned = D.cleanEntry(readForm());

                if (!cleaned) {
                    tell(entry
                        ? "기록을 비우려면 ‘배달 기록 삭제’를 눌러 주세요."
                        : "배달 수입, 지출 또는 메모를 입력해 주세요.");
                    return;
                }

                // GitHub 동기화와 무관하게 우선 현재 브라우저에 저장합니다.
                D.saveDelivery(key, cleaned);
            } catch (error) {
                tell(error.message);
                return;
            }

            // 자동 동기화에는 이 브라우저에 저장된 토큰만 사용합니다.
            const saved = getSavedGitHubToken();
            const repo = repository || saved?.repo || "";
            const token = saved && sameGitHubRepo(saved.repo, repo)
                ? saved.token
                : "";

            if (!repo || !token) {
                render();
                tell("배달 기록을 이 브라우저에 저장했습니다. GitHub에도 올리려면 설정에서 저장소와 토큰을 저장한 뒤 ‘지금 동기화’를 눌러 주세요.");
                return;
            }

            tell("배달 기록을 저장했습니다. GitHub에 동기화하는 중입니다…");

            await busy(async () => {
                try {
                    await D.sync(repo, token);
                    render();
                    tell("배달 기록을 저장하고 GitHub에 동기화했습니다. 다른 기기에서는 Pages 배포가 반영된 뒤 새로고침해 주세요.");
                } catch (error) {
                    // 동기화에 실패해도 로컬 기록과 동기화 대기 변경 사항은 유지됩니다.
                    render();
                    tell(`배달 기록은 이 브라우저에 저장했지만 GitHub 동기화에 실패했습니다: ${error.message} 설정의 ‘지금 동기화’로 다시 시도해 주세요.`);
                }
            });
        });

        byId("delete-delivery")?.addEventListener("click", () => {
            if (!confirm(`${key} 배달 기록만 삭제할까요?`)) return;

            try {
                D.saveDelivery(key, null);
                render();
                tell("배달 기록을 삭제했습니다. 다이소 기록은 그대로입니다.");
            } catch (error) {
                tell(error.message);
            }
        });

        byId("daiso-form")?.addEventListener("submit", event => {
            event.preventDefault();

            try {
                const hours = Number(new FormData(event.currentTarget).get("hours"));
                const draft = readForm();
                const open = byId("expenses").open;
                D.saveHours(key, hours);
                renderDay(D.get(), draft, open);
                tell("다이소 근무를 저장했습니다.");
            } catch (error) {
                tell(error.message);
            }
        });

        preview();
    }

    function renderMonth(state) {
        const year = month.getFullYear();
        const index = month.getMonth();
        const { days, totals: t } = C.monthSummary(state, year, index);

        main.innerHTML = `
            <section class="panel">
                ${dayNav(`${year}년 ${index + 1}월`, "이전 달", "다음 달")}
                ${row(`배달 총수입 (${t.deliveryDays}일 기록)`, won(t.gross, 2))}
                ${row("배달 예상 세금", won(t.tax, 2))}
                ${row("배달 지출", won(t.expense, 2))}
                ${row("배달 순수익", won(t.deliveryNet))}
                ${row(`다이소 세전 급여 (${t.workdays}일 · ${t.hours}시간)`, won(t.daiso.gross))}
                ${row("다이소 고용보험", won(t.daiso.insurance, 2))}
                ${row("다이소 예상 실수령", won(t.daiso.net))}
                ${row("월 합산 예상 실수령", won(t.deliveryNet + t.daiso.net), true)}
            </section>
            <section class="panel">
                <h2>날짜별 기록</h2>
                <div class="day-list">
                    ${days.map(item => {
                        const parts = [];
                        if (item.hasDelivery) parts.push(`배달 ${won(item.delivery.net)}`);
                        if (item.hours === 0) parts.push("다이소 결근");
                        if (item.hours > 0) parts.push(`다이소 ${item.hours}시간`);
                        return `<button type="button" class="day-row" data-date="${item.key}">
                            <strong>${item.date.getDate()}일 ${C.weekday(item.date)}</strong>
                            <span>${parts.join(" · ") || "기록 없음"}</span>
                            <b>${parts.length ? won(item.net) : "입력"}</b>
                        </button>`;
                    }).join("")}
                </div>
            </section>`;

        bindNav(offset => {
            month = new Date(year, index + offset, 1);
            render();
        });

        for (const button of main.querySelectorAll("[data-date]")) {
            button.addEventListener("click", () => {
                selected = C.parseKey(button.dataset.date);
                show("day");
            });
        }
    }

    function bindSave(id, save, message) {
        byId(id).addEventListener("submit", event => {
            event.preventDefault();
            try {
                save(new FormData(event.currentTarget));
                tell(message);
            } catch (error) {
                tell(error.message);
            }
        });
    }

    async function busy(task) {
        main.inert = true;
        main.setAttribute("aria-busy", "true");
        for (const tab of tabs) tab.disabled = true;

        try {
            await task();
        } catch (error) {
            tell(error.message);
        } finally {
            main.inert = false;
            main.removeAttribute("aria-busy");
            for (const tab of tabs) tab.disabled = false;
        }
    }

    function renderSettings(state) {
        const savedGitHub = getSavedGitHubToken();
        main.innerHTML = `
            <section class="panel">
                <h1>설정</h1>
                <form id="start-form">
                    <label>다이소 근무 시작일
                        <input type="date" name="start" value="${html(state.daiso.startDate)}">
                    </label>
                    <p class="hint">시작일을 바꾸면 과거 월 합계도 다시 계산됩니다.
                        비우면 자동 계산만 멈추고 결근·1시간 기록은 남습니다.</p>
                    <div class="actions"><button type="submit">시작일 저장</button></div>
                </form>
            </section>
            <section class="panel">
                <h2>배달 예상 세율</h2>
                <form id="tax-form">
                    <label>예상 세율 (%)
                        <input type="number" name="tax" min="0" max="100" step="any"
                            required value="${Number((state.taxRate * 100).toFixed(10))}">
                    </label>
                    <div class="actions"><button type="submit">세율 저장</button></div>
                </form>
            </section>
            <section class="panel">
                <h2>가져오기 · 백업</h2>
                <p class="hint">기존 배달 기록장의 entries.json을 가져올 수 있습니다.
                    같은 날짜의 배달 기록과 파일에 포함된 설정은 가져오는 값으로 바뀝니다.</p>
                <form id="import-form">
                    <label>JSON 백업 파일
                        <input id="backup-file" type="file" accept=".json,application/json" required>
                    </label>
                    <div class="actions">
                        <button type="submit">기록 가져오기</button>
                        <button type="button" id="download" class="secondary">전체 백업 다운로드</button>
                    </div>
                </form>
            </section>
            <section class="panel">
                <h2>GitHub 수동 동기화 (선택)</h2>
                <p class="hint">GitHub Pages에 올라간 기록은 앱을 열 때 토큰 없이 불러옵니다.
                    새 입력은 먼저 이 브라우저에 저장되며, GitHub에 올릴 때만 토큰이 필요합니다.
                    공개 저장소의 기록과 메모는 누구나 볼 수 있습니다.</p>
                <form id="sync-form" class="fields">
                    <label>저장소 (소유자/저장소)
                        <input name="repo" required placeholder="내계정/daiso-delivery"
                            autocapitalize="none" spellcheck="false"
                            value="${html(repository || savedGitHub?.repo)}">
                    </label>
                    <label>GitHub 토큰
                        <input name="token" type="password" autocomplete="off"
                            autocapitalize="none" spellcheck="false"
                            placeholder="토큰을 붙여넣으세요">
                    </label>
                    <p id="github-token-state" class="hint" aria-live="polite"></p>
                    <div class="actions">
                        <button type="submit">지금 동기화</button>
                        <button type="button" id="save-github-token" class="secondary">
                            토큰 저장
                        </button>
                        <button type="button" id="delete-github-token" class="danger">
                            저장된 토큰 삭제
                        </button>
                    </div>
                    <p id="github-sync-result" class="hint" role="status" aria-atomic="true"></p>
                </form>
            </section>`;

        bindSave("start-form", form => D.saveStart(form.get("start")), "근무 시작일을 저장했습니다.");
        bindSave("tax-form", form => D.saveTax(Number(form.get("tax")) / 100), "예상 세율을 저장했습니다.");

        byId("download").addEventListener("click", () => {
            const file = new Blob([JSON.stringify(D.get(), null, 2) + "\n"], {
                type: "application/json;charset=utf-8"
            });
            const url = URL.createObjectURL(file);
            const link = document.createElement("a");
            link.href = url;
            link.download = `daiso-delivery-${C.key(new Date())}.json`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });

        byId("import-form").addEventListener("submit", event => {
            event.preventDefault();
            const file = byId("backup-file").files[0];
            if (!file || !confirm("백업을 가져올까요? 같은 날짜의 배달 기록은 백업 값으로 바뀝니다.")) return;

            busy(async () => {
                const count = D.importBackup(JSON.parse(await file.text()));
                render();
                tell(`배달 기록 ${count}일을 가져왔습니다.`);
            });
        });

        const syncForm = byId("sync-form");
        const repoInput = syncForm.elements.namedItem("repo");
        const tokenInput = syncForm.elements.namedItem("token");
        const tokenState = byId("github-token-state");
        const deleteTokenButton = byId("delete-github-token");

        function refreshTokenState() {
            const saved = getSavedGitHubToken();
            const repo = repoInput.value.trim();

            deleteTokenButton.disabled = !saved;
            tokenState.textContent = !saved
                ? "이 브라우저에 저장된 토큰이 없습니다."
                : sameGitHubRepo(saved.repo, repo)
                    ? "이 저장소의 토큰이 이 브라우저에 저장되어 있습니다."
                    : `저장된 토큰은 ${saved.repo}에만 사용됩니다.`;
        }

        repoInput.addEventListener("input", refreshTokenState);

        byId("save-github-token").addEventListener("click", () => {
            const repo = repoInput.value.trim();
            const token = tokenInput.value.trim();

            if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo) ||
                [".", ".."].includes(repo.split("/")[1])) {
                tell("저장소 이름을 소유자/저장소 형식으로 입력해 주세요.");
                repoInput.focus();
                return;
            }

            if (!token) {
                tell("저장할 GitHub 토큰을 붙여넣어 주세요.");
                tokenInput.focus();
                return;
            }

            try {
                localStorage.setItem(GITHUB_TOKEN_KEY, JSON.stringify({ repo, token }));
                repository = repo;
                tokenInput.value = "";
                refreshTokenState();
                tell("토큰을 이 브라우저에 저장했습니다.");
            } catch {
                tell("토큰을 저장하지 못했습니다. 브라우저의 사이트 데이터 설정을 확인해 주세요.");
            }
        });

        deleteTokenButton.addEventListener("click", () => {
            try {
                localStorage.removeItem(GITHUB_TOKEN_KEY);
                tokenInput.value = "";
                refreshTokenState();
                tell("이 브라우저에 저장된 토큰을 삭제했습니다. 수입 기록은 그대로입니다.");
            } catch {
                tell("저장된 토큰을 삭제하지 못했습니다.");
            }
        });

        syncForm.addEventListener("submit", event => {
            event.preventDefault();

            const result = byId("github-sync-result");
            const button = syncForm.querySelector('button[type="submit"]');
            const repo = repoInput.value.trim();
            const typedToken = tokenInput.value.trim();
            const saved = getSavedGitHubToken();
            const savedToken = saved && sameGitHubRepo(saved.repo, repo)
                ? saved.token
                : "";
            const token = typedToken || savedToken;

            if (!token) {
                result.textContent = "이 저장소에 사용할 GitHub 토큰을 입력해 주세요.";
                tokenInput.focus();
                return;
            }

            repository = repo;
            result.textContent = "동기화 중입니다…";
            button.textContent = "동기화 중…";
            button.disabled = true;
            tell("");

            busy(async () => {
                try {
                    await D.sync(repo, token);
                } catch (error) {
                    result.textContent = `동기화 실패: ${error.message}`;
                    return;
                } finally {
                    button.textContent = "지금 동기화";
                    button.disabled = false;
                }

                render();
                const newResult = byId("github-sync-result");
                const stored = getSavedGitHubToken();
                const hasMatchingToken = stored && sameGitHubRepo(stored.repo, repo) &&
                    stored.token === token;

                newResult.textContent = hasMatchingToken
                    ? "동기화 완료. 다른 기기에서는 Pages 배포가 반영된 뒤 새로고침하세요."
                    : "동기화 완료. 이번에 사용한 토큰은 저장하지 않았습니다. 다른 기기에서는 Pages 배포가 반영된 뒤 새로고침하세요.";

                const bounds = newResult.getBoundingClientRect();
                if (bounds.top < 0 || bounds.bottom > window.innerHeight - 75) {
                    newResult.scrollIntoView({ block: "center" });
                }
            });
        });

        refreshTokenState();
    }

    for (const tab of tabs) {
        tab.addEventListener("click", () => {
            if (tab.dataset.view === "month" && view === "day") {
                month = new Date(selected.getFullYear(), selected.getMonth(), 1);
            }
            show(tab.dataset.view);
        });
    }

    async function init() {
        for (const tab of tabs) tab.disabled = true;

        let loadMessage = "";

        try {
            const loaded = await D.loadPublished();

            if (loaded === "missing") {
                loadMessage = "아직 공개된 기록 파일이 없습니다. 이 브라우저에 저장된 기록을 표시합니다.";
            }
        } catch {
            loadMessage = "공개 기록을 불러오지 못했습니다. 이 브라우저에 저장된 기록을 표시합니다.";
        }

        try {
            render();
            for (const tab of tabs) tab.disabled = false;
            if (loadMessage) tell(loadMessage);
        } catch (error) {
            main.textContent = "기록을 읽지 못했습니다. 덮어쓰기를 막기 위해 앱을 중지했습니다.";
            tell(error.message);
        }
    }

    init();
})();
