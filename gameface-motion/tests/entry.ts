// Entry for the test bundle only: the public API plus the element writer, so the
// tests can read the values the write layer composes. Not part of the package.
export * from '../src/gameface-motion';
export { getWriter } from '../src/write-layer/element-writer';
