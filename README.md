# SpookPad design cropper

A browser crop tool for custom-printed mousepads. The customer uploads an image, frames it on the pad, and the cropped file is attached to the Shopify cart line.

This is the cropper used on the SpookPads Personalizada product: [spookpads.com/products/spookpad-personalizado](https://spookpads.com/products/spookpad-personalizado). It was built in December 2026.

## En español

Recortador para la SpookPad Personalizada. El cliente sube una imagen, la encuadra en la alfombrilla (90 × 40 cm o 120 × 60 cm) y al carrito viaja el recorte, ya en la proporción correcta y con los DPI escritos en el JPEG. No usa librerías externas: el recorte se hace en un canvas.

Built for SpookPads (spookpads.com).

## What it does

The customer picks a PNG, JPG or WEBP. A modal opens with the pad’s aspect ratio as a bright frame. Everything outside that frame is dimmed and will be discarded.

They can drag the image, pinch or use the zoom slider, and move it with the arrow keys when the canvas is focused. Escape cancels. A short quality line shows the print DPI: 150 or more is good, 100 to 149 is fair, below 100 is poor. If the file is small, the tool also names the minimum pixel size for 150 DPI.

Confirming the crop produces a JPEG named `recorte-90x40cm.jpg` (or the chosen size), kept under the Shopify line-item limit (20 MB by default). The JFIF header is set to the real print DPI, so the factory file already knows its physical size. If you enable it, the original image is attached as a second line-item property, when that file also fits under the limit.

If the customer switches to another size with the same proportions, the crop is rebuilt automatically. If the proportions change (for example from 90 × 40 to 120 × 60), they have to frame it again. The add-to-cart button stays blocked until a crop for the selected size is confirmed. Dynamic checkout buttons are hidden on this product, because Shop Pay and similar buttons send the file name without uploading the file.

## How it works

`SpDesignCropper` in `assets/sp-design-cropper.js` is a small script with no dependencies.

- `SpDesignCropper.open({ img, widthCm, heightCm, view, maxBytes, onConfirm, onCancel })` opens the modal.
- `SpDesignCropper.render(...)` builds the file from a saved view, without opening the modal. That path is used when the size changes but the ratio stays the same.

The snippet `snippets/sp-design-upload.liquid` draws the drop zone, reads the selected variant title for a pattern like `90 x 40 cm`, and writes two file inputs on the product form: `properties[Diseño]` for the crop and, if enabled, `properties[Imagen original]`.

The crop does not depend on the preview size on screen. Output resolution aims at 300 DPI, then steps down if the canvas or the 20 MB limit requires it, with a ceiling of 16 million pixels so large phones do not run out of memory.

## Sizes

The snippet does not hardcode the pad sizes. It reads width and height in centimetres from the variant title (`90 x 40 cm`, `120 × 60 cm`, and so on). On SpookPads the Personalizada is sold in 90 × 40 cm and 120 × 60 cm. A 45 × 49 cm variant also works if the title includes those numbers.

Recommended pixels at 150 DPI:

| Size | Pixels at 150 DPI |
| --- | --- |
| 90 × 40 cm | 5315 × 2362 |
| 120 × 60 cm | 7087 × 3543 |

Accepted uploads: PNG, JPG or WEBP, up to 80 MB. The cropped JPEG is limited to 20 MB so it can travel with the order.

## Install in a Shopify theme

1. Copy `assets/sp-design-cropper.js` and `assets/sp-design-cropper.css` into the theme `assets` folder.
2. Copy `snippets/sp-design-upload.liquid` into `snippets`.
3. In the product section (usually `sections/main-product.liquid`), add the block from `theme/main-product-block-schema.json` to the section `{% schema %}`.
4. In that same section, render the snippet where the other blocks are rendered. A ready-made branch is in `theme/render-block.liquid`:

```liquid
{%- when 'sp_design_upload' -%}
  {% render 'sp-design-upload', product: product, product_form_id: product_form_id, block: block, section: section %}
```

The form id variable has to be the same one the add-to-cart form uses. Dawn and Ride call it `product_form_id`.

5. In the theme editor, open the custom product template and add the “Design upload” block. Place it above the buy buttons. Check that each variant title contains the size in centimetres, for example `L (90 x 40 cm)`.

The snippet already loads the CSS and JS, hides Shop Pay on that product form, and refuses checkout until a crop is confirmed.

If your theme already has `.sp-upload` styles, you can delete the upload-field rules at the bottom of `sp-design-cropper.css` and keep only the `.sp-crop` rules. The copy in this repo includes both so the snippet works on its own.

## Screenshots

The local demo, with a generated sample image (not a customer design):

![Crop modal for a 90 × 40 cm pad](assets/screenshots/crop-modal-90x40.png)

![Preview after confirming the crop](assets/screenshots/preview-90x40.png)

## Local demo

Open `index.html` in a browser, or from this folder run:

```bash
python3 -m http.server 8080
```

Then go to [http://localhost:8080](http://localhost:8080). You can upload your own image or click “Use sample image”. There is no cart: the demo stops once the crop has been generated.

## License

MIT. Built for SpookPads (spookpads.com).
