import { beforeEach, describe, expect, it, vi } from "vitest";
import { TermsOfUseStore } from "../runtime/TermsOfUseStore";
import { TermsOfUseController } from "../ui/TermsOfUseController";

const setupDom = () => {
    document.body.innerHTML = `
        <div id="modal-export" class="modal show"></div>
        <a href="#" class="terms-of-use-link">Terms of use</a>
        <div id="modal-terms" class="modal">
            <div id="terms-asking">
                <button id="terms-decline"></button>
                <button id="terms-accept"></button>
            </div>
            <div id="terms-reading"></div>
        </div>
    `;
};

const memoryStorage = () => {
    const values = new Map<string, string>();
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); }
    };
};

const bindController = () => {
    const store = new TermsOfUseStore(memoryStorage());
    const showModal = vi.fn();
    // Bootstrap fires `hide.bs.modal` as the modal starts closing, `hidden.bs.modal` once it is hidden.
    const hideModal = vi.fn(() => { $("#modal-terms").trigger("hide.bs.modal").trigger("hidden.bs.modal"); });
    const controller = new TermsOfUseController({ store, showModal, hideModal });
    controller.bind();
    return { controller, store, showModal, hideModal };
};

describe("TermsOfUseController", () => {
    beforeEach(() => {
        setupDom();
    });

    it("shows the terms with Accept and Decline, and remembers an acceptance", async () => {
        const { controller, store, showModal, hideModal } = bindController();

        const answer = controller.confirm();
        expect(showModal).toHaveBeenCalledTimes(1);
        expect($("#terms-asking").css("display")).not.toBe("none");
        expect($("#terms-reading").css("display")).toBe("none");

        $("#terms-accept").trigger("click");

        await expect(answer).resolves.toBe(true);
        expect(hideModal).toHaveBeenCalled();
        expect(store.isAccepted()).toBe(true);
        await expect(controller.confirm()).resolves.toBe(true);
        expect(showModal).toHaveBeenCalledTimes(1);
    });

    it("answers false when the terms are declined, and asks again next time", async () => {
        const { controller, store, showModal } = bindController();

        const answer = controller.confirm();
        $("#terms-decline").trigger("click");

        await expect(answer).resolves.toBe(false);
        expect(store.isAccepted()).toBe(false);
        void controller.confirm();
        expect(showModal).toHaveBeenCalledTimes(2);
    });

    it("answers false when the modal is closed without an answer", async () => {
        const { controller } = bindController();

        const answer = controller.confirm();
        $("#modal-terms").trigger("hide.bs.modal");

        await expect(answer).resolves.toBe(false);
    });

    it("does not let the end of a closing fade decline the next request", async () => {
        const { controller } = bindController();

        void controller.confirm();
        $("#modal-terms").trigger("hide.bs.modal");
        const answer = controller.confirm();
        $("#modal-terms").trigger("hidden.bs.modal");
        $("#terms-accept").trigger("click");

        await expect(answer).resolves.toBe(true);
    });

    it("keeps the export modal scrollable when the terms close over it", () => {
        bindController();
        document.body.classList.remove("modal-open");

        $("#modal-terms").trigger("hidden.bs.modal");

        expect(document.body.classList.contains("modal-open")).toBe(true);
    });

    it("shows the terms for reading only from a terms-of-use link", () => {
        const { store, showModal } = bindController();

        $(".terms-of-use-link").trigger("click");

        expect(showModal).toHaveBeenCalledTimes(1);
        expect($("#terms-asking").css("display")).toBe("none");
        expect($("#terms-reading").css("display")).not.toBe("none");
        expect(store.isAccepted()).toBe(false);
    });
});
