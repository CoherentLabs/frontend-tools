# gf.navigate

> Documentation index: https://frontend-tools.coherent-labs.com/llms.txt lists every page of this documentation as Markdown; the full text is in https://frontend-tools.coherent-labs.com/llms-full.txt.

Source: https://frontend-tools.coherent-labs.com/e2e/api/gf/page/navigate/

## gf.navigate(url: string): Promise<void>

Navigates to the specified URL.

- **`url`**: The URL to navigate to.
- Returns a promise that resolves when the new page has been parsed and its scripts have run (its `document.readyState` is no longer `loading`). Images and fonts may still be loading. A page still loading after 8 seconds rejects the promise.

The `url` argument can receive either local or remote URLs. If you want to navigate to a local file, you can use the `gf.navigate` method with a file path. The file path could be either absolute or relative to the Player directory specified via `gamefacePath` command argument. For example, if you want to navigate to a local HTML file, you can use the following code:

```js
gf.navigate('D:/my-directory/my-file.html');
```

Or if you want to navigate to a file relative to the Player’s directory, you can use the following code:

```js
gf.navigate('./my-file.html');
```

## Usage

```js
describe('Test script', function () {
    it('Test 1', async () => {
        await gf.navigate('https://localhost:3000/');
    });
});
```
