import { BaseParser } from "../core/BaseParser";
import {
  OzonStrategy,
  ozonProductCardSelector,
  ozonProductHeadingSelector,
  ozonProductPriceSelector,
} from "../strategies/OzonStrategy";

const isProductPage = () => window.location.pathname.startsWith("/product/");

(function boot(): void {
  const strategy = new OzonStrategy();
  const parser = new BaseParser(strategy);
  parser.init();

  if (!isProductPage()) return;

  // Общий наблюдатель видит новые карточки, но не появление цены внутри уже созданной колонки Ozon.
  // Отслеживаем изменения цены и заголовка товара. Общий обход остаётся страховкой.
  const observer = new MutationObserver((mutations) => {
    if (!isProductPage()) return;

    const cards = new Set<HTMLElement>();
    let headingChanged = false;
    for (const mutation of mutations) {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      if (!target || target.closest(strategy.selectors.unitPrice)) continue;

      const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
      // Добавление или перенос нашей плашки не должны запускать ещё один пересчёт.
      if (
        nodes.length &&
        nodes.every((node) => node instanceof Element && node.matches(strategy.selectors.unitPrice))
      ) {
        continue;
      }

      // Текст может измениться на месте, а весь блок цены — добавиться или замениться целиком.
      const touches = (selector: string) =>
        target.closest(selector) ||
        nodes.some((node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector)));

      headingChanged ||= Boolean(touches(ozonProductHeadingSelector));
      const card = target.closest<HTMLElement>(strategy.getCardSelector());
      if (card?.matches(ozonProductCardSelector) && touches(ozonProductPriceSelector)) {
        cards.add(card);
      }
    }

    // Заголовок расположен в другой колонке и может появиться позже цены, хотя нужен для вычисления веса.
    if (headingChanged) {
      document.querySelectorAll<HTMLElement>(ozonProductCardSelector).forEach((card) => cards.add(card));
    }

    // Ozon может обновить несколько узлов за один раз. Для одной карточки достаточно одного пересчёта.
    for (const card of cards) {
      if (!card.isConnected) continue;
      // Если в этом же пакете добавили целую карточку, её уже обработает общий наблюдатель.
      const isNew = mutations.some((mutation) => Array.from(mutation.addedNodes).some((node) => node.contains(card)));
      if (!isNew && strategy.shouldProcess(card)) parser.tryProcess(card, "Ozon product change");
    }
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
})();
