//! DesignHub core: the design/ folder, screens and interactions, checks, rendering and code generation.
//! Shared by the native CLI and the WebAssembly build used in the review app.

pub mod design;
pub mod diff;
pub mod drift;
pub mod gen;
pub mod interact;
pub mod lex;
pub mod ops;
pub mod query;
pub mod render;
pub mod screen;
pub mod validate;

pub use design::Design;
