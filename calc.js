"use strict";

const LedgerCalc = (() => {
    const WAGE = 10320;
    const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
    const weekday = date => WEEKDAYS[date.getDay()];

    function key(date) {
        const year = String(date.getFullYear()).padStart(4, "0");
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    }

    function parseKey(value) {
        const [year, month, day] = value.split("-").map(Number);
        const date = new Date(0);
        date.setFullYear(year, month - 1, day);
        date.setHours(0, 0, 0, 0);
        return date;
    }

    function validKey(value) {
        return typeof value === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(value) &&
            key(parseKey(value)) === value;
    }

    function delivery(entry, rate) {
        const amount = field => {
            const value = Number(entry?.[field]);
            return Number.isFinite(value) ? value : 0;
        };

        const gross = amount("baemin") + amount("coupang");
        const tax = gross * rate;
        const expense = amount("fuel") + amount("repair") + amount("other");

        return { gross, tax, expense, net: gross - tax - expense };
    }

    function hoursFor(daiso, day, today = key(new Date())) {
        if (!daiso.startDate || day < daiso.startDate || day > today ||
            parseKey(day).getDay() === 0) return null;

        const override = daiso.hours[day];
        return override === 0 || override === 1 ? override : 2;
    }

    function daisoPay(hours) {
        const gross = (hours ?? 0) * WAGE;
        const insurance = gross * 9 / 1000;
        return { gross, insurance, net: gross - insurance };
    }

    function monthSummary(state, year, month, today = key(new Date())) {
        const last = new Date(year, month + 1, 0).getDate();
        const totals = {
            gross: 0, tax: 0, expense: 0, deliveryNet: 0,
            deliveryDays: 0, hours: 0, workdays: 0
        };
        const days = [];

        for (let day = 1; day <= last; day++) {
            const date = new Date(year, month, day);
            const dateKey = key(date);
            const entry = state.entries[dateKey];
            const result = delivery(entry, state.taxRate);
            const hours = hoursFor(state.daiso, dateKey, today);

            totals.gross += result.gross;
            totals.tax += result.tax;
            totals.expense += result.expense;
            totals.deliveryNet += result.net;
            if (entry) totals.deliveryDays++;
            totals.hours += hours ?? 0;
            if (hours > 0) totals.workdays++;

            days.push({
                date,
                key: dateKey,
                hours,
                hasDelivery: Boolean(entry),
                delivery: result,
                net: result.net + daisoPay(hours).net
            });
        }

        totals.daiso = daisoPay(totals.hours);
        return { days, totals };
    }

    return Object.freeze({
        key, parseKey, validKey, weekday, delivery, hoursFor, daisoPay, monthSummary
    });
})();
