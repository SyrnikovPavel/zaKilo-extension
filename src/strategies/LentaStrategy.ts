import { ParserStrategy } from "@/core/ParserStrategy";
import { isUnitLabel, type NoneUnitLabel, type UnitLabel } from "@/types/IStrategy";
import { getConvertedUnit, roundNumber } from "@/utils/converters";

const catalogCard = 'div.product-card[automation-id="productCard"]';
const desktopCard = 'lu-product-page-desktop[automation-id="product-details-desktop-info"]';
const mobileCard = "lu-detail-card-price-block-mobile";
const sliderLayout = "zakilo-lenta-slider";
const basketCard = '[automation-id="cart-goods-card"]';
const catalogName = '[automation-id="product-names"]';
const productName = 'h1[automation-id="product-page-name-title"]';
const basketPrice = "lu-cart-item-card-description .price-per-unit";
const positionPrice = ".product-position-price .price";
const counterPrice = ".detail-card-price .counter-block .price-of > .experimental-price > lui-view-price";
const rublesPattern = /^\d+(?:[ \u00a0\u202f]\d{3})*$/;
const noQuantity = { unitLabel: null, multiplier: null } as NoneUnitLabel;

export class LentaStrategy extends ParserStrategy {
  constructor() {
    super();
    this.strategyName = "Lenta";
    this.selectors = {
      card: `${catalogCard}, ${desktopCard}, ${mobileCard}, ${basketCard}`,
      name: `${catalogName}, ${productName}`,
      price: '[automation-id="product-price"] > :is(.main-price, [automation-id="product-main-price"])',
      unitPrice: '[data-testid="unit-price"]',
    };
  }

  private findOwn(cardEl: Element, selector: string): HTMLElement | undefined {
    return Array.from(cardEl.querySelectorAll<HTMLElement>(selector)).find(
      (el) => el.closest(this.selectors.card) === cardEl,
    );
  }

  private findMainPrice(cardEl: Element): Element | undefined {
    const price = this.selectors.price;
    if (cardEl.matches(basketCard)) return this.findOwn(cardEl, basketPrice);
    if (cardEl.matches(desktopCard)) {
      return this.findOwn(cardEl, `lu-detail-card-price-block ${counterPrice}`) ?? this.findOwn(
        cardEl,
        `.add-to-cart-block > .product-card-price-wrapper > lu-product-card-price > lu-price-with-badge > ${price}`,
      );
    }
    if (cardEl.matches(mobileCard)) {
      return this.findOwn(cardEl, `[automation-id="product-price-mobile-block"] ${price}`);
    }
    if (this.findCatalogCounter(cardEl)?.querySelector('[automation-id="goods-card-quantity"]')) {
      return this.findOwn(cardEl, positionPrice);
    }
    return this.findOwn(cardEl, price);
  }

  private findCatalogCounter(cardEl: Element): HTMLElement | undefined {
    return this.findOwn(cardEl, 'lu-product-card-footer lu-card-product-counter[automation-id="catalog-listing-counter"]');
  }

  private findName(cardEl: Element): Element | null | undefined {
    if (cardEl.matches(basketCard)) return this.findOwn(cardEl, '[automation-id="cart-product-name"]');
    if (cardEl.matches(mobileCard)) {
      return cardEl.closest(".site-main")?.querySelector(`lu-product-page-mobile ${productName}`);
    }
    return this.findOwn(cardEl, cardEl.matches(desktopCard) ? productName : catalogName);
  }

  private findBadge(cardEl: Element): HTMLElement | undefined {
    return this.findOwn(cardEl, this.selectors.unitPrice);
  }

  override shouldProcess(cardEl: HTMLElement): boolean {
    return Boolean((this.findMainPrice(cardEl) && this.findName(cardEl)) || this.findBadge(cardEl));
  }

  override process(cardEl: HTMLElement): void {
    if (!this.findName(cardEl)) {
      this.findBadge(cardEl)?.remove();
      return;
    }

    try {
      super.process(cardEl);
    } catch (error) {
      this.findBadge(cardEl)?.remove();
      throw error;
    }
  }

  private parseWeightText(text: string, exact = false): UnitLabel | null {
    const normalized = text.trim().toLowerCase().replace(/\s+/g, " ");
    const match = normalized.match(
      /(?<![\d.,])(?:(\d+) *\* *)?(\d+(?: \d{3})*(?:[.,]\d+)?) *(кг|мл|гр|г|л|шт)(?![\p{L}\p{N}])/u,
    );
    if (!match || (exact && match[0] !== normalized)) return null;

    const [, count, value, unit] = match;
    const amount = Number(value.replace(/ /g, "").replace(",", ".")) * Number(count ?? 1);
    if (!Number.isFinite(amount)) return null;
    const converted = getConvertedUnit(amount, unit);
    return isUnitLabel(converted) ? converted : null;
  }

  parsePrice(cardEl: HTMLElement): number {
    const priceElement = this.findMainPrice(cardEl);
    if (!priceElement) throw new Error("Элемент цены не найден");

    let rubles: string | undefined;
    let kopecks: string | undefined;
    if (priceElement.matches(basketPrice)) {
      const match = priceElement.textContent?.trim().match(/^([\d \u00a0\u202f]+?)(?:[,.](\d{2}))?\s*₽\s+за\s+\S/iu);
      rubles = match?.[1];
      kopecks = match?.[2] ?? "";
    } else if (priceElement.matches(positionPrice)) {
      rubles = priceElement.querySelector(":scope > span:first-child")?.textContent?.trim();
      kopecks = priceElement.querySelector(":scope > .kopecks")?.textContent?.trim();
    } else {
      rubles = priceElement.querySelector('[automation-id="view-price-rubles"]')?.textContent?.trim();
      kopecks = priceElement.querySelector('[automation-id="view-price-kopecks"]')?.textContent?.trim();
    }
    if (!rubles || !rublesPattern.test(rubles) || kopecks === undefined || !/^(?:\d{2})?$/.test(kopecks)) {
      throw new Error("Цена не распознана");
    }
    const price = Number(`${rubles.replace(/\s/g, "")}.${kopecks || "00"}`);
    if (!Number.isFinite(price)) throw new Error("Цена не распознана");
    return price;
  }

  parseQuantity(cardEl: HTMLElement): UnitLabel | NoneUnitLabel {
    const price = this.findMainPrice(cardEl);
    if (price?.matches(`${basketPrice}, ${positionPrice}`)) {
      const denominator = price.textContent?.trim().match(/₽\s+за\s+(.+)$/iu)?.[1]?.replace(/\.$/, "");
      if (!denominator) return noQuantity;
      if (!/^(?:1\s*)?шт$/iu.test(denominator)) {
        return this.parseWeightText(denominator.replace(/^(кг|г|л|мл)$/iu, "1 $1"), true) ?? noQuantity;
      }
    }
    if (cardEl.matches(`${desktopCard}, ${mobileCard}`)) {
      const suffix = price?.querySelector(":scope > .main-price-net")?.textContent;
      const denominator = suffix?.trim().match(/^\/\s*(.*кг)$/i)?.[1];
      const quantity = denominator && this.parseWeightText(denominator.replace(/^кг$/i, "1 кг"), true);
      if (quantity) return quantity;
    }

    const name = this.findName(cardEl);
    const isCatalog = cardEl.matches(catalogCard);
    const pack = isCatalog
      ? this.findOwn(cardEl, ".card-name_package")
      : name?.querySelector(cardEl.matches(basketCard) ? ".product-name > span" : ".product-package");
    const title = name?.getAttribute("title") || name?.closest(".lu-product-card-name[title]")?.getAttribute("title");
    const packText = (pack?.textContent ?? "").trim()
      .replace(/(\d)\s*l$/i, "$1 л")
      .replace(/(\d)\s*пак\.?$/i, "$1 шт");
    const meters = packText.match(/^(\d+(?:[.,]\d+)?)\s*м$/i)?.[1];
    if (meters) {
      const length = Number(meters.replace(",", "."));
      if (Number.isFinite(length)) return getConvertedUnit(length, "м");
    }
    const quantity = this.parseWeightText(packText) ?? this.parseWeightText(title || name?.textContent || "");
    if (quantity) return quantity;

    if (isCatalog) {
      const label = this.findOwn(cardEl, positionPrice)?.textContent?.trim();
      const pack = label?.match(/^Цена\s+за\s+(.+)$/is)?.[1];
      const providedQuantity = pack ? this.parseWeightText(pack, true) : null;
      if (providedQuantity) return providedQuantity;
    }

    return noQuantity;
  }

  renderUnitPrice(cardEl: Element, unitPrice: number, unitLabel: string): void {
    // shortcut: correct one Number step below a half, use decimal arithmetic if finer precision is needed.
    const rounded = roundNumber(unitPrice + (unitPrice * Number.EPSILON) / 2, 0);
    this.renderBadge(cardEl, `${rounded}\u2009₽/${unitLabel}`, "rgb(230, 245, 239)");
  }

  renderNoneUnitPrice(cardEl: Element): void {
    this.renderBadge(cardEl, "Нет инф.", "var(--accent-color,rgba(0, 69, 198, 0.13))");
  }

  private renderBadge(cardEl: Element, text: string, backgroundColor: string): void {
    const mainPrice = this.findMainPrice(cardEl);
    const purchase = mainPrice?.closest("lu-detail-card-price-block");
    const stock = purchase?.nextElementSibling;
    const priceBlock = (stock?.matches("lu-availability-product-detail") ? stock : purchase)
      ?? (mainPrice?.matches(basketPrice) ? mainPrice : mainPrice?.parentElement);
    if (!priceBlock) throw new Error("Блок цены не найден");
    const footer = (mainPrice?.matches(positionPrice) ? this.findCatalogCounter(cardEl) : priceBlock)
      ?.closest("lu-product-card-footer") ?? null;
    const belowStock = footer !== null && cardEl.contains(footer);
    let badge = this.findBadge(cardEl);
    if (!badge) {
      badge = document.createElement("span");
      badge.setAttribute("data-testid", "unit-price");
      Object.assign(badge.style, {
        display: "inline-block",
        color: "rgb(0, 0, 0)",
        padding: "2px",
        borderRadius: "4px",
        fontWeight: "900",
        fontSize: "max(12px, 0.7vw)",
      });
    }
    const ownRow = belowStock || Boolean(purchase);
    const sideMargin = ownRow ? "0px" : "0.4em";
    if (badge.style.marginLeft !== sideMargin || badge.style.order !== (belowStock ? "1" : "")) {
      Object.assign(badge.style, {
        alignSelf: ownRow ? "flex-start" : "",
        order: belowStock ? "1" : "",
        marginTop: ownRow ? "2px" : "",
        marginLeft: sideMargin,
        marginRight: sideMargin,
      });
    }
    if (badge.textContent !== text) {
      badge.textContent = text;
      badge.style.backgroundColor = backgroundColor;
    }
    if (belowStock) {
      if (footer.lastElementChild !== badge) footer.append(badge);
      this.fitProductSlider(cardEl);
    } else if (priceBlock.nextElementSibling !== badge) {
      priceBlock.after(badge);
    }
  }

  private fitProductSlider(cardEl: Element): void {
    const slider = cardEl.closest("lu-products-slider-wrapper > .slider-block > lu-products-slider");
    const block = slider?.parentElement;
    const wrapper = block?.parentElement;
    if (!slider || !block || !wrapper) return;

    // Let the tallest slide size the row and pass its height through the card wrappers.
    if (wrapper.style.maxHeight !== "none") wrapper.style.maxHeight = "none";
    if (block.style.height !== "auto") block.style.height = "auto";
    if (!slider.classList.contains(sliderLayout)) slider.classList.add(sliderLayout);

    if (!document.getElementById(sliderLayout)) {
      const style = document.createElement("style");
      style.id = sliderLayout;
      const scope = `lu-products-slider.${sliderLayout}`;
      style.textContent = `
        ${scope} .slider-content { align-items: stretch; }
        ${scope} :is(.slider-item, .product-slide, lu-product-card-slot, lu-product-slider-card) {
          display: flex;
          align-items: stretch;
          height: auto;
        }
        ${scope} ${catalogCard} { height: auto; }
      `;
      document.head.append(style);
    }
  }
}
