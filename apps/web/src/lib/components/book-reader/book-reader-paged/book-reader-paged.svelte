<script lang="ts">
  import { browser } from '$app/environment';
  import {
    nextChapter$,
    sectionList$,
    sectionProgress$
  } from '$lib/components/book-reader/book-toc/book-toc';
  import {
    contentClasses,
    contentStyle,
    type ReaderColours,
    type ReaderStyle
  } from '$lib/components/book-reader/reader-style';
  import type { BookmarkManager, PageManager } from '$lib/components/book-reader/types';
  import { whenFontReady } from '$lib/components/book-reader/when-font-ready';
  import type { BooksDbBookmarkData } from '$lib/data/database/books-db/versions/books-db';
  import {
    disableWheelNavigation$,
    skipKeyDownListener$,
    swipeThreshold$,
    userFonts$
  } from '$lib/data/store';
  import { isMobile$ } from '$lib/functions/utils';
  import { hasHighlight, refreshHighlights } from '$lib/host/host-highlights';
  import { HIGHLIGHT_NAME } from '$lib/host/host-lookup';
  import { isSaveDue, markSaveDue } from '$lib/host/host-search';
  import { setHostView } from '$lib/host/host-view';
  import { HostViewPaged } from '$lib/host/host-view-paged';
  import { faBookmark, faSpinner } from '@fortawesome/free-solid-svg-icons';
  import { debounceTime, filter, fromEvent, Subject, takeUntil, tap, throttleTime } from 'rxjs';
  import { createEventDispatcher, onDestroy, tick } from 'svelte';
  import Fa from 'svelte-fa';
  import { swipe } from 'svelte-gestures';
  import { layoutKey } from './page-cache';
  import { PagedReader, type PagePlace } from './paged-reader';

  export let bookId: number;

  /** The sections of the book, as its children. */
  export let content: HTMLElement;

  /** Bookmark units of each section. */
  export let counts: number[];

  export let style: ReaderStyle;

  export let colours: ReaderColours;

  export let width: number;

  export let height: number;

  export let autoBookmark: boolean;

  export let autoBookmarkTime: number;

  export let bookmarkData: Promise<BooksDbBookmarkData | undefined>;

  export let exploredCharCount: number;

  export let bookCharCount: number;

  export let isBookmarkScreen = false;

  export let bookmarkManager: BookmarkManager | undefined;

  export let pageManager: PageManager | undefined;

  const dispatch = createEventDispatcher<{
    bookmark: void;
    contentChange: HTMLElement;
  }>();

  /** As `column-gap` below. */
  const GAP = 40;

  const overflowClass = 'overflow-hidden';

  const destroy$ = new Subject<void>();

  let screenEl: HTMLElement | undefined;

  let displayEl: HTMLElement | undefined;

  let measureEl: HTMLElement | undefined;

  let reader: PagedReader | undefined;

  /** What is open, or being opened. */
  let openedContent: HTMLElement | undefined;

  let openedLayout = '';

  /** Whether the font chosen is the one measured with. */
  let isFontReady = true;

  let isLoading = true;

  let place: PagePlace | undefined;

  /** Where the bookmark icon is, when it is not on the first line of the page. */
  let bookmarkRect: DOMRect | undefined;

  let screenRect: DOMRect | undefined;

  let { verticalMode } = style;

  $: ({ verticalMode } = style);

  $: columnCount = verticalMode ? 1 : style.pageColumns || Math.ceil(width / 1000);

  $: layout = browser && width && height ? layoutKey(style, width, height) : '';

  $: if (displayEl && measureEl && layout) {
    void update(content, layout);
  }

  $: bookmarkData.then((data) => showBookmark(data, place));

  $: pageStyle = [
    contentStyle(style, colours),
    `max-width: ${width}px`,
    verticalMode ? `max-height: ${height}px` : '',
    `--book-content-child-width: ${width}px`,
    `--book-content-child-height: ${height}px`,
    !verticalMode && columnCount === 1 ? `--book-content-child-column-width: ${width}px` : '',
    `--book-content-column-count: ${columnCount}`,
    `--book-content-image-max-width: ${verticalMode ? width : (width + GAP) / columnCount - GAP}px`
  ]
    .filter(Boolean)
    .join('; ');

  $: pageClasses = [contentClasses(style), style.avoidPageBreak && 'book-content--avoid-page-break']
    .filter(Boolean)
    .join(' ');

  if (browser) {
    // because Yomitan popup creates overflow on vertical-rl
    document.body.classList.add(overflowClass);

    fromEvent<WheelEvent>(document.body, 'wheel', { passive: true })
      .pipe(
        filter(() => !$disableWheelNavigation$ && !$skipKeyDownListener$),
        throttleTime(50),
        takeUntil(destroy$)
      )
      .subscribe((ev) => {
        const isForward = ev.deltaX ? ev.deltaX > 0 !== verticalMode : ev.deltaY >= 0;
        turn(isForward);
      });
  }

  nextChapter$.pipe(takeUntil(destroy$)).subscribe((chapterId) => {
    const section = Array.from(content.children).findIndex(
      (element) => element.id === chapterId || element.querySelector(`[id="${chapterId}"]`)
    );

    if (section > -1) {
      void reader?.open(section, 0, true);
    }
  });

  onDestroy(() => {
    document.body.classList.remove(overflowClass);
    setHostView(undefined);

    // Before the reader: its end would have the page just turned to saved.
    destroy$.next();
    destroy$.complete();

    reader?.destroy();
    openedContent = undefined;
  });

  function pageLayout() {
    return {
      key: isFontReady ? openedLayout : undefined,
      geometry: { vertical: verticalMode, stride: (verticalMode ? height : width) + GAP }
    };
  }

  /** Opens the book, or lays it out again when something that moves the page breaks changed. */
  async function update(newContent: HTMLElement, newLayout: string) {
    if (newContent === openedContent && newLayout === openedLayout) {
      return;
    }

    const isSameBook = newContent === openedContent;
    if (isSameBook) {
      // At once: the elements take the new layout before anything else runs.
      reader?.invalidateLayout();
    }
    openedContent = newContent;
    openedLayout = newLayout;

    [isFontReady] = await Promise.all([whenFontReady(style, $userFonts$), tick()]);

    if (isSameBook) {
      if (openedLayout === newLayout) {
        void reader?.setLayout(pageLayout());
      }
      return;
    }

    const data = await bookmarkData;
    if (openedContent === newContent && displayEl && measureEl) {
      open(newContent, data, displayEl, measureEl);
    }
  }

  function open(
    book: HTMLElement,
    data: BooksDbBookmarkData | undefined,
    display: HTMLElement,
    measure: HTMLElement
  ) {
    reader?.destroy();
    reader = new PagedReader({
      bookId,
      sections: Array.from(book.children),
      counts,
      display,
      measure,
      layout: pageLayout(),
      onDisplay: () => {
        refreshHighlights();
        dispatch('contentChange', screenEl!);
      },
      isHeld: () => !window.getSelection()?.isCollapsed || hasHighlight(HIGHLIGHT_NAME)
    });

    setHostView(new HostViewPaged(reader));
    pageManager = reader;
    bookmarkManager = reader;
    bookCharCount = reader.charCount;

    reader.isLoading$.subscribe((value) => (isLoading = value));
    reader.place$.subscribe(onPlace);

    if (autoBookmark) {
      reader.place$
        .pipe(
          filter(({ isUser }) => isUser),
          tap(markSaveDue),
          debounceTime(autoBookmarkTime * 1000),
          // Last: what is still to be saved when the book closes is not its place any more.
          takeUntil(destroy$)
        )
        .subscribe(() => {
          if (isSaveDue()) {
            dispatch('bookmark');
          }
        });
    }

    reader.scrollToBookmark(
      data ?? { dataId: bookId, progress: 0, lastBookmarkModified: 0, exploredCharCount: 0 }
    );
  }

  function onPlace(newPlace: PagePlace) {
    place = newPlace;
    exploredCharCount = reader!.countAt(place.section, place.start);
    sendProgress(place);
  }

  function sendProgress({ section, start }: PagePlace) {
    const reference = reader!.sections[section].id;
    const entries = sectionList$.getValue();
    const current = entries.findIndex((entry) => entry.reference === reference);

    if (current === -1) {
      return;
    }

    const { length } = reader!.textOf(section);

    sectionProgress$.next(
      new Map(
        entries.map((entry, i) => {
          const progress = i < current ? 100 : 0;
          return [
            entry.reference,
            { ...entry, progress: i === current ? (100 * start) / (length || 1) : progress }
          ];
        })
      )
    );
  }

  function showBookmark(data: BooksDbBookmarkData | undefined, shown: PagePlace | undefined) {
    const count = data?.exploredCharCount;

    if (!reader || !shown || !count) {
      isBookmarkScreen = false;
      return;
    }

    const first = reader.countAt(shown.section, shown.start);
    const after = reader.countAt(shown.section, shown.end);
    isBookmarkScreen = count === first || (count > first && count < after);
    bookmarkRect = undefined;
    screenRect = screenEl?.getBoundingClientRect();

    if (isBookmarkScreen && count !== first) {
      const { section, offset } = reader.placeOfCount(count);
      const point = reader.textOf(section).pointAt(offset);
      const range = document.createRange();
      range.setStart(point.node, point.offset);
      range.setEnd(point.node, point.offset + 1);
      bookmarkRect = reader.toDisplayed([range])[0]?.getBoundingClientRect();
    }
  }

  function turn(isForward: boolean) {
    if (isForward) {
      reader?.nextPage();
    } else {
      reader?.prevPage();
    }
  }

  function onSwipe({ detail }: CustomEvent<{ direction: 'top' | 'right' | 'left' | 'bottom' }>) {
    if (!$skipKeyDownListener$ && (detail.direction === 'left' || detail.direction === 'right')) {
      turn((detail.direction === 'left') !== verticalMode);
    }
  }

  function onKeydown(ev: KeyboardEvent) {
    if (
      $skipKeyDownListener$ ||
      ev.altKey ||
      ev.ctrlKey ||
      ev.shiftKey ||
      ev.metaKey ||
      ev.repeat
    ) {
      return;
    }

    switch (ev.code) {
      case 'ArrowLeft':
      case 'KeyA':
        turn(verticalMode);
        break;
      case 'ArrowRight':
      case 'KeyD':
        turn(!verticalMode);
        break;
      case 'ArrowUp':
        turn(false);
        break;
      case 'ArrowDown':
        turn(true);
        break;
      default:
    }
  }
</script>

<div
  bind:this={screenEl}
  class={pageClasses}
  style={pageStyle}
  use:swipe={{ timeframe: 500, minSwipeDistance: $swipeThreshold$, touchAction: 'pan-y' }}
  on:swipe={onSwipe}
>
  <div class="book-content-container" bind:this={displayEl} />
</div>

<!--
  Pages are laid out here to find where they start, before they are displayed. In the flow of the page
  as they will be: Chromium gives furigana another height in an absolutely positioned element.
-->
<div class="measure">
  <div class={pageClasses} style={pageStyle}>
    <div class="book-content-container" bind:this={measureEl} />
  </div>
</div>

{#if isLoading}
  <div
    class="fixed inset-0 flex h-full w-full items-center justify-center text-7xl"
    style:color={colours.fontColor}
    style:background-color={colours.backgroundColor}
  >
    <Fa icon={faSpinner} spin />
  </div>
{/if}

{#if isBookmarkScreen}
  {@const margin = style.firstDimensionMargin}
  {@const side = verticalMode ? (screenRect?.top ?? 0) : (screenRect?.left ?? 0)}
  {@const iconWidth = $isMobile$ ? 15 : 20}
  <div
    class="fixed h-3 w-3 text-base opacity-25 sm:text-xl"
    style:color={colours.fontColor}
    style:top={verticalMode
      ? `max(0.5rem, ${side}px - 2rem)`
      : bookmarkRect
        ? `${bookmarkRect.top}px`
        : margin
          ? `${margin}px`
          : '0.5rem'}
    style:left={verticalMode
      ? bookmarkRect
        ? `${bookmarkRect.left}px`
        : margin
          ? `${width - margin}px`
          : undefined
      : `max(${iconWidth}px, ${side}px - ${iconWidth}px)`}
    style:right={verticalMode && !bookmarkRect && !margin ? '0.75rem' : undefined}
  >
    <Fa icon={faBookmark} />
  </div>
{/if}

<svelte:window on:keydown={onKeydown} />

<style lang="scss">
  @import '../styles';

  .book-content {
    overflow: hidden;
    // Here too: `pageStyle` replaces the style attribute, where the swipe action sets it. Without it,
    // the browser takes the swipes for itself.
    touch-action: pan-y;
    width: var(--book-content-child-width, 95vh);
  }

  .measure {
    block-size: 0;
    overflow: hidden;
    visibility: hidden;
  }

  .book-content-container {
    column-count: var(--book-content-column-count, 1);
    column-width: var(
      --book-content-child-column-width,
      auto
    ); // required for WebKit + column-count 1
    column-gap: 40px;
    column-fill: auto;
    height: var(--book-content-child-height, 95vh);

    :global(.ttu-illustration-container) {
      max-width: var(--book-content-image-max-width, 95vh) !important;
      max-height: var(--book-content-child-height, 95vh) !important;
    }
  }

  .book-content {
    :global(svg),
    :global(img) {
      max-width: var(--book-content-image-max-width, 100vw);
      max-height: var(--book-content-child-height, 100vh);
    }

    &.book-content--avoid-page-break {
      :global(p) {
        break-inside: avoid;
      }
    }

    :global(.ttu-img-container) {
      // Needed for Blink rendering engine
      break-inside: avoid;
    }
  }

  .book-content--writing-vertical-rl {
    .book-content-container {
      column-width: var(--book-content-child-height, 100vh);
      width: 100%;
    }

    :global(.book-content-container > *:not(.ttu-book-html-wrapper) > *:has(ruby):has(rt)),
    :global(
      .book-content-container
        > div.ttu-book-html-wrapper
        > div.ttu-book-body-wrapper
        > *
        > *:has(ruby):has(rt)
    ) {
      padding-right: 10px !important;
    }
  }

  .book-content--writing-horizontal-rl {
    :global(.book-content-container > *:not(.ttu-book-html-wrapper) > *:has(ruby):has(rt)),
    :global(
      .book-content-container
        > div.ttu-book-html-wrapper
        > div.ttu-book-body-wrapper
        > *
        > *:has(ruby):has(rt)
    ) {
      padding-top: 10px !important;
    }
  }
</style>
