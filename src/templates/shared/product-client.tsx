"use client";

import clsx from "clsx";
import { ChevronLeft, ChevronRight, Minus, Play, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { DeliveryCheck } from "@/components/storefront/delivery-check";
import { addToCartAction } from "@/lib/actions/cart-actions";
import { track } from "@/lib/tracking/events";
import { imageSrcSet, thumbnailUrl } from "@/lib/image-sizes";
import type { ProductPhoto, Purchase } from "@/lib/catalog/product-page";
import { choose, initialSelection, missingOption, photosFor, selectedVariant, valueState, type Selection } from "@/lib/catalog/variant-picker";
import { formatPaise, percentOff } from "@/lib/money";
import { checkChoices, choicesBlocked, defaultChoices, type ChoiceGroup } from "@/lib/catalog/choices";
import type { DesignKey } from "../core/define";
import { CompareToggle, Countdown, NotifyMe } from "./card-client";
import { ChoiceFields, NoteField } from "./choice-fields";
import { announceAdded, RememberProduct, showMessage, useShop, WishlistHeart } from "./shop-client";

type Settings = {
  galleryLayout: "left" | "bottom" | "stacked"; imageFit: "contain" | "cover"; enableZoom: boolean; stickyGallery: boolean; showSku: boolean;
  showQuantity: boolean; showBuyNow: boolean; showWishlist: boolean; showShare: boolean; showPincodeCheck: boolean; stickyAddToCartMobile: boolean;
};

function Gallery({ photos, settings, soldOut, square }: { photos: ProductPhoto[]; settings: Settings; soldOut: boolean; /** Things and plates; people and clothes are taller. */ square: boolean }) {
  const shape = square ? "aspect-square" : "aspect-4/5";
  const [index, setIndex] = useState(0);
  const zoom = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLUListElement>(null);
  if (photos.length === 0) return <div className={clsx("flex items-center justify-center bg-(--c-surface) text-xs text-(--c-muted)", shape)}>No photo yet</div>;
  const current = photos[Math.min(index, photos.length - 1)];
  const step = (by: number) => setIndex((i) => (Math.min(i, photos.length - 1) + by + photos.length) % photos.length);
  const frame = clsx("h-full w-full", settings.imageFit === "contain" ? "object-contain" : "object-cover");
  const picture = (photo: ProductPhoto, eager: boolean) => photo.videoUrl ? (
    <video src={photo.videoUrl} poster={photo.url || undefined} aria-label={photo.alt} controls playsInline preload="none" className="h-full w-full bg-black object-contain" />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- the sizes were made at upload; photos come from any configured CDN host
    <img src={photo.url} srcSet={imageSrcSet(photo.url)} sizes="(min-width: 768px) 50vw, 100vw" alt={photo.alt} width={photo.width ?? undefined} height={photo.height ?? undefined} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} className={frame} style={{ objectPosition: photo.position }} />
  );
  const label = soldOut && <span className="absolute top-3 left-3 bg-(--c-text) px-3 py-1.5 text-xs text-(--c-bg)">Sold out</span>;
  const arrow = "absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center bg-white/80 text-black";
  const thumbs = settings.galleryLayout !== "stacked" && photos.length > 1 && (
    <ul className={clsx("gap-2 max-md:hidden", settings.galleryLayout === "left" ? "flex max-h-160 w-18 shrink-0 flex-col overflow-y-auto" : "flex flex-wrap")}>
      {photos.map((photo, i) => (
        <li key={photo.id}>
          <button type="button" aria-label={photo.videoUrl ? "Show the video" : `Show photo ${i + 1}: ${photo.alt}`} aria-current={photo === current} onClick={() => setIndex(i)} className={clsx("relative block border", photo === current ? "border-(--c-text)" : "border-transparent opacity-70 hover:opacity-100")}>
            {photo.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- a stored small size
              <img src={thumbnailUrl(photo.url)} alt="" loading="lazy" className="aspect-4/5 w-16 object-cover" />
            ) : <span className="block aspect-4/5 w-16 bg-black" />}
            {photo.videoUrl && <Play aria-hidden className="absolute inset-0 m-auto h-6 w-6 fill-white text-white drop-shadow" />}
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <div className={clsx(settings.stickyGallery && settings.galleryLayout !== "stacked" && "md:sticky md:top-24")}>
      {/* Phones: swipe through all photos. */}
      <div className="relative md:hidden">
        <ul ref={strip} tabIndex={0} aria-label="Photos" className="theme-snap -mx-4 flex overflow-x-auto" onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
          {photos.map((photo, i) => (
            <li key={photo.id} className={clsx("w-full shrink-0 snap-center bg-(--c-surface)", shape)}>{picture(photo, i === 0)}</li>
          ))}
        </ul>
        {label}
        {photos.length > 1 && (
          <p className="flex justify-center gap-1.5 pt-3" aria-hidden>
            {photos.map((photo, i) => <span key={photo.id} className={clsx("h-1.5 w-1.5 rounded-full bg-(--c-text)", i !== index && "opacity-25")} />)}
          </p>
        )}
      </div>
      {settings.galleryLayout === "stacked" ? (
        <ul className="grid grid-cols-2 gap-(--gap-grid) max-md:hidden">
          {photos.map((photo, i) => <li key={photo.id} className={clsx("relative bg-(--c-surface)", shape)}>{picture(photo, i === 0)}{i === 0 && label}</li>)}
        </ul>
      ) : (
        <div className={clsx("max-md:hidden", settings.galleryLayout === "left" ? "flex gap-3" : "space-y-3")}>
          {settings.galleryLayout === "left" && thumbs}
          <div className={clsx("relative flex-1 overflow-hidden bg-(--c-surface)", shape)}>
            {settings.enableZoom && !current.videoUrl ? (
              <button type="button" aria-label="Open photo in full size" className="block h-full w-full cursor-zoom-in" onClick={() => zoom.current?.showModal()}>{picture(current, index === 0)}</button>
            ) : picture(current, index === 0)}
            {label}
            {photos.length > 1 && (
              <>
                <button type="button" aria-label="Previous photo" className={clsx(arrow, "left-2")} onClick={() => step(-1)}><ChevronLeft aria-hidden /></button>
                <button type="button" aria-label="Next photo" className={clsx(arrow, "right-2")} onClick={() => step(1)}><ChevronRight aria-hidden /></button>
              </>
            )}
          </div>
          {settings.galleryLayout === "bottom" && thumbs}
        </div>
      )}
      <dialog ref={zoom} aria-label="Photo in full size" className="m-0 h-dvh max-h-none w-screen max-w-none bg-(--c-bg) p-0" onKeyDown={(e) => (e.key === "ArrowLeft" ? step(-1) : e.key === "ArrowRight" && step(1))}>
        <div className="relative h-full w-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- the largest stored size */}
          <img src={current.url || undefined} alt={current.alt} loading="lazy" className="h-full w-full object-contain" />
          <button type="button" aria-label="Close" className="absolute top-3 right-3 flex h-11 w-11 items-center justify-center bg-white text-black" onClick={() => zoom.current?.close()}><X aria-hidden /></button>
          {photos.length > 1 && (
            <>
              <button type="button" aria-label="Previous photo" className={clsx(arrow, "left-3")} onClick={() => step(-1)}><ChevronLeft aria-hidden /></button>
              <button type="button" aria-label="Next photo" className={clsx(arrow, "right-3")} onClick={() => step(1)}><ChevronRight aria-hidden /></button>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}

export function SizeGuide({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" aria-haspopup="dialog" className="min-h-9 text-xs underline underline-offset-4" onClick={() => dialog.current?.showModal()}>Size guide</button>
      <dialog ref={dialog} aria-label="Size guide" onClick={(e) => e.target === e.currentTarget && dialog.current?.close()} className="m-auto max-h-[85dvh] w-[min(92vw,42rem)] overflow-y-auto bg-(--c-bg) p-6 text-(--c-text) backdrop:bg-black/50">
        <button type="button" aria-label="Close size guide" className="float-right -mt-2 -mr-2 flex h-11 w-11 items-center justify-center" onClick={() => dialog.current?.close()}><X aria-hidden /></button>
        {children}
      </dialog>
    </>
  );
}

export function ProductMain({
  productId, name, photos, videoUrl, purchase, settings, wantedVariantId, taxIncluded, pincodeUrl, head, highlights, details, below, sizeGuide, paths, buttonClassName, design = "fashion", groups = [], launchAt = null, launchText = "", servedText = null, returnText = null,
}: {
  /** How the page is arranged. */
  design?: DesignKey; groups?: ChoiceGroup[]; launchAt?: string | null; launchText?: string; servedText?: string | null; /** Said before buying, when it differs from the rule of the store. */ returnText?: string | null;
  /** The few facts that decide, near the price; the full sheet goes below both columns. */
  highlights?: ReactNode; below?: ReactNode;
  productId: string; name: string; photos: ProductPhoto[]; videoUrl: string | null; purchase: Purchase; settings: Settings; wantedVariantId: string | null; taxIncluded: boolean; /** Null: no connected courier can answer. */ pincodeUrl: string | null;
  head: ReactNode; details: ReactNode; sizeGuide: ReactNode; paths: { cart: string; checkout: string }; buttonClassName: string;
}) {
  const { options, variants, single } = purchase;
  const shop = useShop();
  const router = useRouter();
  const [selection, setSelection] = useState<Selection>(() => initialSelection(variants, options, wantedVariantId));
  const [quantity, setQuantity] = useState(1);
  const [chosenIds, setChosenIds] = useState(() => defaultChoices(groups));
  const [note, setNote] = useState("");
  const [choiceProblem, setChoiceProblem] = useState<{ groupId: string | null; text: string } | null>(null);
  const food = design === "food";
  const [problem, setProblem] = useState<{ option: string | null; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [barShown, setBarShown] = useState(false);
  const buttons = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);

  const variant = selectedVariant(variants, options, selection);
  const ofChoice = photosFor(photos, selection);
  // The first photo is the picture of the video until it plays.
  const shots: ProductPhoto[] = videoUrl ? [...ofChoice, { ...(ofChoice[0] ?? { url: "", width: null, height: null, blurDataUrl: null, position: "50% 50%", options: {} }), id: "video", alt: `Video of ${name}`, videoUrl }] : ofChoice;
  const chosen = single ?? variant;
  const anyToBuy = !launchAt && !choicesBlocked(groups) && (single ? single.canBuy : variants.some((v) => v.canBuy));
  const extra = groups.flatMap((g) => g.options).reduce((sum, o) => sum + (chosenIds.includes(o.id) ? o.priceInPaise : 0), 0);
  const prices = variants.map((v) => v.priceInPaise);
  const cheapest = variants.length > 0 ? variants.reduce((a, b) => (b.priceInPaise < a.priceInPaise ? b : a)) : null;
  const shown = chosen ?? cheapest;
  const range = !chosen && new Set(prices).size > 1;
  const max = chosen?.max ?? 1;
  const amount = Math.max(1, Math.min(quantity, max));

  // On phones a bar with the button follows once the button itself has left the screen.
  useEffect(() => {
    if (!settings.stickyAddToCartMobile || !buttons.current) return;
    const watch = new IntersectionObserver(([entry]) => setBarShown(!entry.isIntersecting && entry.boundingClientRect.top < 0));
    watch.observe(buttons.current);
    return () => watch.disconnect();
  }, [settings.stickyAddToCartMobile]);

  function add(then: "stay" | "checkout") {
    const missing = missingOption(options, selection);
    if (missing) {
      setProblem({ option: missing, text: `Please select a ${missing.toLowerCase()}` });
      picker.current?.querySelector<HTMLInputElement>(`fieldset[data-option="${CSS.escape(missing)}"] input:not(:disabled)`)?.focus();
      return;
    }
    const choices = checkChoices(groups, chosenIds);
    if (!choices.ok) {
      setChoiceProblem({ groupId: choices.groupId, text: choices.message });
      picker.current?.querySelector<HTMLInputElement>(`fieldset[data-group="${CSS.escape(choices.groupId ?? "")}"] input:not(:disabled)`)?.focus();
      return;
    }
    if (!shop || !chosen?.canBuy) return;
    setProblem(null);
    setChoiceProblem(null);
    start(async () => {
      const form = new FormData();
      form.set("quantity", String(amount));
      if (variant) form.set("variantId", variant.id);
      if (choices.optionIds.length > 0) form.set("optionIds", choices.optionIds.join(","));
      if (note.trim()) form.set("note", note);
      const result = await addToCartAction(shop.param, productId, form).catch(() => ({ error: "This did not work. Please check your connection and try again." }));
      if (result.error) {
        setProblem({ option: null, text: result.error });
        router.refresh();
        return;
      }
      if ("added" in result && result.added) track({ type: "cart_item_added", item: result.added });
      if (then === "checkout") router.push(paths.checkout);
      else {
        const notice = "notice" in result && result.notice;
        announceAdded(shop, notice || (food ? "Added to your order" : "Added to bag"), food ? "View order" : "View bag", Boolean(notice));
        router.refresh();
      }
    });
  }

  const off = shown ? percentOff(shown.mrpInPaise, shown.priceInPaise) : 0;
  const price = shown && (
    <>
      <span className="text-[1.35em] font-medium">{range && "From "}{formatPaise(shown.priceInPaise + extra)}</span>
      {shown.mrpInPaise && !range && (
        <>
          <s className="text-(--c-muted)"><span className="sr-only">MRP </span>{formatPaise(shown.mrpInPaise + extra)}</s>
          {off > 0 && <span className="text-(--c-sale)">{off}% off</span>}
        </>
      )}
    </>
  );
  const total = chosen && food ? `, ${formatPaise((chosen.priceInPaise + extra) * amount)}` : "";
  const addLabel = !anyToBuy ? "Sold out" : pending ? "Adding..." : food ? `Add to order${total}` : design === "classic" || design === "electronics" ? "Add to cart" : "Add to bag";

  const gallery = <Gallery key={shots.map((s) => s.id).join()} photos={shots} settings={settings} soldOut={!anyToBuy && !launchAt} square={design !== "fashion" && design !== "minimal"} />;
  const priceBlock = (
        <div aria-live="polite">
          <p className="flex flex-wrap items-baseline gap-3">{price}</p>
          {taxIncluded && <p className="mt-1 text-xs text-(--c-muted)">Inclusive of all taxes</p>}
        </div>
  );
  const choices = (
        <div ref={picker} className="space-y-5">
          {options.map((option) => (
            <fieldset key={option.name} data-option={option.name} aria-describedby={problem?.option === option.name ? "option-problem" : undefined}>
              <div className="mb-2 flex items-center justify-between">
                <legend className="float-left text-xs font-medium">
                  {option.name}
                  {selection[option.name] && <span className="font-normal text-(--c-muted)">: {selection[option.name]}</span>}
                </legend>
                {/^size/i.test(option.name) && sizeGuide}
              </div>
              <div className={clsx(design === "bold" && !option.isColour ? "grid grid-cols-4 gap-2 sm:grid-cols-5" : design === "electronics" && !option.isColour ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "flex flex-wrap gap-2")}>
                {option.values.map(({ value, hex }) => {
                  const state = valueState(variants, selection, option.name, value);
                  const checked = selection[option.name] === value;
                  const swatch = option.isColour && hex;
                  return (
                    <label key={value} title={value} className={clsx("relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2", state === "none" && "cursor-not-allowed")}>
                      <input
                        type="radio"
                        name={`option-${option.name}`}
                        value={value}
                        checked={checked}
                        disabled={state === "none"}
                        className="peer sr-only"
                        onChange={() => {
                          setSelection(choose(variants, options, selection, option.name, value));
                          setProblem(null);
                        }}
                      />
                      <span
                        className={clsx(
                          "flex items-center justify-center",
                          swatch ? "h-9 w-9 rounded-full border border-(--c-border) ring-offset-2" : clsx("min-w-11 rounded-(--r-corner) border px-4 text-xs", design === "bold" || design === "electronics" ? "min-h-14 !text-sm font-medium" : "min-h-11"),
                          swatch ? checked && "ring-1 ring-(--c-text)" : checked ? "border-(--c-text) bg-(--c-text) text-(--c-bg)" : "border-(--c-border)",
                          state !== "ok" && "opacity-45",
                          state !== "ok" && !swatch && "line-through"
                        )}
                        style={swatch ? { background: hex } : undefined}
                      >
                        {swatch ? <span className="sr-only">{value}</span> : value}
                        {state === "none" && <span className="sr-only"> (sold out)</span>}
                        {state === "conflict" && <span className="sr-only"> (changes your other choice)</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
              {problem?.option === option.name && <p id="option-problem" role="alert" className="mt-2 text-xs text-(--c-sale)">{problem.text}</p>}
            </fieldset>
          ))}
          <ChoiceFields groups={groups} chosen={chosenIds} problem={choiceProblem} onChange={(next) => {
            setChosenIds(next);
            setChoiceProblem(null);
          }} />
          {choiceProblem?.groupId === null && <p role="alert" className="text-xs text-(--c-sale)">{choiceProblem.text}</p>}
          {food && anyToBuy && <NoteField value={note} onChange={setNote} />}
        </div>
  );
  const buying = (
    <>
        {chosen?.canBuy && chosen.left !== null && <p className="text-xs font-medium text-(--c-sale)">Only {chosen.left} left</p>}
      {servedText && <p className="text-sm">{servedText}</p>}
      {launchAt && (
        <div className="space-y-4 border-y border-(--c-border) py-5">
          <p className="font-medium">{launchText}</p>
          <Countdown to={launchAt} />
          <NotifyMe productId={productId} label="Get one email when you can buy it" buttonClassName={buttonClassName} />
        </div>
      )}
      {!launchAt && !anyToBuy && <NotifyMe productId={productId} label="Get one email when it is back" buttonClassName={buttonClassName} />}
        <div ref={buttons} className="space-y-3">
          {settings.showQuantity && anyToBuy && (
            <div role="group" aria-label="Quantity" className="inline-flex items-center border border-(--c-border)">
              <button type="button" aria-label="One less" disabled={amount <= 1} className="flex h-11 w-11 items-center justify-center disabled:opacity-30" onClick={() => setQuantity(amount - 1)}><Minus className="h-3.5 w-3.5" aria-hidden /></button>
              <span aria-live="polite" className="min-w-8 text-center text-xs">{amount}</span>
              <button type="button" aria-label="One more" disabled={!chosen || amount >= max} className="flex h-11 w-11 items-center justify-center disabled:opacity-30" onClick={() => setQuantity(amount + 1)}><Plus className="h-3.5 w-3.5" aria-hidden /></button>
            </div>
          )}
          {!launchAt && <div className={clsx("flex flex-col gap-3", design !== "classic" && "sm:flex-row")}>
            <button type="button" disabled={!anyToBuy || pending} onClick={() => add("stay")} className={clsx(buttonClassName, "flex-1", (design === "bold" || food) && "min-h-14 !text-sm")}>{addLabel}</button>
            {settings.showBuyNow && anyToBuy && (
              <button type="button" disabled={pending} onClick={() => add("checkout")} className={clsx(buttonClassName, "flex-1 !border-(--c-accent) !bg-(--c-accent) !text-(--c-accent-text)")}>Buy now</button>
            )}
          </div>}
          {problem && problem.option === null && <p role="alert" className="text-xs text-(--c-sale)">{problem.text}</p>}
          <div className="flex flex-wrap gap-x-6">
            {design === "electronics" && <CompareToggle productId={productId} name={name} className="min-h-11" />}
            {settings.showWishlist && <WishlistHeart productId={productId} name={name} withText />}
            {settings.showShare && (
              <button
                type="button"
                className="min-h-11 text-xs underline-offset-4 hover:underline"
                onClick={async () => {
                  const url = window.location.href.split("?")[0];
                  try {
                    if (navigator.share) await navigator.share({ title: name, url });
                    else {
                      await navigator.clipboard.writeText(url);
                      showMessage({ text: "Link copied" });
                    }
                  } catch {
                    // The shopper closed the share window.
                  }
                }}
              >
                Share
              </button>
            )}
          </div>
        </div>
    </>
  );
  const after = (
    <>
        {pincodeUrl && settings.showPincodeCheck && <DeliveryCheck url={pincodeUrl} />}
        {returnText && <p className="text-xs">{returnText}</p>}
        {settings.showSku && chosen?.sku && <p className="text-xs text-(--c-muted)">SKU: {chosen.sku}</p>}
    </>
  );
  const arranged: Record<DesignKey, ReactNode> = {
    fashion: (
      <div className="grid gap-8 md:grid-cols-2 md:gap-12">
        {gallery}
        <div className="space-y-6">{head}{priceBlock}{choices}{buying}{after}{details}</div>
      </div>
    ),
    // The box with price and button stands apart, so it is found at once.
    classic: (
      <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-[1.15fr_1fr_18rem]">
        {gallery}
        <div className="space-y-6">{head}{highlights}{choices}</div>
        <div className="h-fit space-y-5 rounded-(--r-corner) border border-(--c-border) p-5 md:col-start-2 lg:sticky lg:top-40 lg:col-start-3">{priceBlock}{buying}{after}</div>
      </div>
    ),
    minimal: (
      <div className="grid gap-10 md:grid-cols-[1.6fr_1fr] md:gap-20">
        {gallery}
        <div className="h-fit space-y-8 md:sticky md:top-28">{head}{priceBlock}{choices}{buying}{after}{details}</div>
      </div>
    ),
    bold: (
      <div className="space-y-6">
        {head}
        <div className="grid gap-8 md:grid-cols-[1.5fr_1fr] md:gap-12">
          {gallery}
          <div className="h-fit space-y-7 md:sticky md:top-20 [&_p]:[--c-muted:var(--c-text)]">{priceBlock}{highlights}{choices}{buying}{after}{details}</div>
        </div>
      </div>
    ),
    // The plate is small, the choices are the page.
    food: (
      <div className="mx-auto grid max-w-5xl gap-8 md:grid-cols-[22rem_1fr] md:gap-12">
        {gallery}
        <div className="space-y-6">{head}{priceBlock}{choices}{buying}{after}{details}</div>
      </div>
    ),
    electronics: (
      <div className="grid gap-8 md:grid-cols-2 md:gap-14">
        {gallery}
        <div className="space-y-6">{head}{highlights}{choices}<div className="space-y-4 rounded-(--r-corner) bg-(--c-surface) p-5">{priceBlock}{buying}</div>{after}</div>
      </div>
    ),
  };

  return (
    <>
      <RememberProduct productId={productId} />
      {arranged[design]}
      {below}
      {barShown && anyToBuy && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-4 border-t border-(--c-border) bg-(--c-bg) p-3 md:hidden">
          <p className="flex flex-1 flex-wrap items-baseline gap-2 text-xs">{price}</p>
          <button type="button" disabled={pending} onClick={() => add("stay")} className={buttonClassName}>{addLabel}</button>
        </div>
      )}
    </>
  );
}
