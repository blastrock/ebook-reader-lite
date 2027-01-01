# ebook-reader-lite

The reader of the [ッツ Ebook Reader](https://github.com/ttu-ttu/ebook-reader), and only the reader,
for [Yomimoto](https://github.com/blastrock/yomimoto), an Android app for reading Japanese with
instant dictionary lookup and Anki card creation.

It is not deployed as a website: Yomimoto embeds its static build and drives it from a WebView. The
library, the import of books and their deletion belong to the app. For a reader to use in a browser,
see the original.

Compared with the original:

- a book is laid out a few pages at a time in paged mode, so that a long chapter opens at once;
- the app can look up the word tapped, search the book, set its colours and open it at a position;
- the book manager, cloud sync, statistics and custom reading point are gone.

`CLAUDE.md` describes how it is built, tested and released.

## License

BSD-3-Clause, like the original: see [LICENSE](LICENSE).
