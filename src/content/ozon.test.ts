import { expect, it, vi } from "vitest";
import { BaseParser } from "../core/BaseParser";

it("updates the existing Ozon product card without waiting for the rescan timer", async () => {
  const url = window.location.href;
  const root = document.createElement("main");
  root.innerHTML = `
    <div data-widget="webProductHeading"><h1>Грецкий орех 500 г</h1></div>
    <div data-widget="webStickyColumn">
      <div class="price"></div>
      <div data-widget="webPriceDecreasedCompact">Стало дешевле</div>
    </div>`;
  document.body.append(root);
  window.history.replaceState(null, "", "/product/gretskiy-oreh-5411620318/");

  const init = vi.spyOn(BaseParser.prototype, "init");
  const process = vi.spyOn(BaseParser.prototype, "tryProcess");
  const nativeObserve = MutationObserver.prototype.observe;
  const observers = new Set<MutationObserver>();
  vi.spyOn(MutationObserver.prototype, "observe").mockImplementation(function (
    this: MutationObserver,
    target: Node,
    options?: MutationObserverInit,
  ) {
    observers.add(this);
    nativeObserve.call(this, target, options);
  });
  vi.useFakeTimers();

  const badgeSelector = '[data-testid="unit-price"]';
  try {
    await import("./ozon");
    const price = root.querySelector(".price")!;
    expect(root.querySelector(badgeSelector)).toBeNull();

    price.innerHTML = '<div><span class="tsHeadline600Large">540 ₽</span></div>';
    await vi.advanceTimersByTimeAsync(0);
    const badge = root.querySelector(badgeSelector);
    expect(badge?.textContent).toBe("1080 ₽ за 1 кг");
    expect(process).toHaveBeenCalledTimes(1);

    const priceText = price.querySelector("span")!.firstChild as Text;
    priceText.data = "550 ₽";
    priceText.data = "600 ₽";
    await vi.advanceTimersByTimeAsync(0);
    expect(badge?.textContent).toBe("1200 ₽ за 1 кг");
    expect(root.querySelectorAll(badgeSelector)).toHaveLength(1);
    expect(process).toHaveBeenCalledTimes(2);

    price.replaceChildren();
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector(badgeSelector)).toBeNull();
    expect(process).toHaveBeenCalledTimes(3);

    const heading = root.querySelector("h1")!;
    const headingWidget = heading.parentElement!;
    heading.remove();
    price.innerHTML = '<div data-widget="webPrice"><span class="tsHeadline600Large">540 ₽</span></div>';
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector(badgeSelector)).toBeNull();

    headingWidget.append(heading);
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector(badgeSelector)?.textContent).toBe("1080 ₽ за 1 кг");

    process.mockClear();
    price.closest('[data-widget="webStickyColumn"]')!.remove();
    const replacement = document.createElement("div");
    replacement.dataset.widget = "webStickyColumn";
    root.append(replacement);
    replacement.innerHTML = '<div data-widget="webPrice"><span class="tsHeadline600Large">555 ₽</span></div>';
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector(badgeSelector)?.textContent).toBe("1110 ₽ за 1 кг");
    expect(process).toHaveBeenCalledTimes(1);
  } finally {
    for (const parser of init.mock.contexts) {
      if (parser instanceof BaseParser) parser.destroy();
    }
    for (const observer of observers) observer.disconnect();
    root.remove();
    window.history.replaceState(null, "", url);
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
