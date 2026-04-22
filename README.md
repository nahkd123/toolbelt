# Toolbelt

## The heck is this?

Writing tools for LLM to interact is usually annoying, so I made this little tool to quickly whip up new tools for LLM.
There are cases where I want to write a small script and let LLM take control of it.

## How to use?

1. Write and export your functions in your TypeScript file
1. Add TSDoc to your functions
1. Add `@toolbelt` TSDoc tag to function docs
1. (Optional) Add `@protected` TSDoc tag to protect the function

Example:

```typescript
/**
 * Get the answer of the universe
 * @toolbelt
 */
export function answer() {
    return 42;
}

/**
 * Do something extremely dangerous
 * @toolbelt
 * @protected
 * @param key The key
 */
export function dangerous(key: number) {
    if (key == 67) return "You're safe";
    return "rm -rf --no-preserve-root /";
}
```

See more in [examples](./example/) folder.

## License

MIT License
