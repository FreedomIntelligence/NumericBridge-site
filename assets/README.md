# Site, hardware and model identity marks

## NumericBridge favicon

`favicon.svg` preserves the existing bridge mark and its light/dark color-scheme
variants, extracted unchanged from the original homepage's SVG data URL.
`favicon.png` (96 × 96), `apple-touch-icon.png` (180 × 180), and `favicon.ico`
(16, 32, and 48 px) render the same light variant on the site's `#f7f5f2`
background so the dark bridge and red center remain legible on any surface.
These stable, same-origin files let browsers and search crawlers request the
brand icon directly. They live in `assets/` so the canonical site bundle includes
them with the pinned frontend revision.

## Hardware marks

These marks identify the hardware vendor in configuration selectors. They are
local static assets; the page does not contact vendor servers when rendering.

- `nvidia.svg`: the unchanged **Eye Mark** path from NVIDIA's official header
  `n24-nvidia-logo` symbol, with a viewBox around that mark.
  Source: https://www.nvidia.com/en-us/about-nvidia/legal-info/logo-brand-usage/
- `ascend.svg`: the unmodified Ascend community header logo.
  Source: https://www.hiascend.com/_static3/logo1.BQ2XZIjU.svg

Retrieved 2026-11-17. Brand marks belong to their respective owners and are used
for identification. CPU uses a neutral inline chip icon.

## Model families

`model-logos.svg` bundles the Qwen, DeepSeek, Gemma, Hugging Face, Meta and
OpenAI static marks from Lobe Icons. Source revision: `34270bc208d7122778dc00b30bd460f97ea03216`.
Source: https://github.com/lobehub/lobe-icons/tree/34270bc208d7122778dc00b30bd460f97ea03216/packages/static-svg/icons

The upstream MIT notice is retained in `LOBE-ICONS-LICENSE.txt`. Internal gradient
IDs are namespaced when assembling the SVG symbols. Nemotron reuses NVIDIA’s mark;
unnamed synthetic fixtures use a neutral model icon. Marks identify model families,
including explicitly named random/tiny configurations; the model labels retain
the actual configuration. All assets are served locally.

## NumericBridge README supporters

`readme-supporters-light.png` and `readme-supporters-dark.png` contain the seven
acknowledged institutions on transparent canvases. Both variants use the same
column starts and row centers. The dark version uses light lettering where the
original lettering would blend into the page. The marks belong to their
respective owners.

| Institution | Source artwork |
| --- | --- |
| Sun Yat-sen University | [Green](https://www.sysu.edu.cn/images/logo1.png) · [White](https://www.sysu.edu.cn/images/zhuzhanLOGO.png) |
| The Chinese University of Hong Kong, Shenzhen | [Horizontal bilingual mark](https://www.cuhk.edu.cn/sites/default/files/zh-hans_logo.png) |
| Shenzhen Loop Area Institute | [Color](https://www.slai.edu.cn/sites/default/files/2026-03/%E9%A6%96%E9%A1%B5logo_black.png) · [White](https://www.slai.edu.cn/sites/default/files/2026-10/logo%E5%8F%8D%E7%99%BD%E7%A8%BF_c1.png) |
| China Merchants Lion Rock AI Lab | [Previously published NumericBridge artwork](https://github.com/FreedomIntelligence/NumericBridge/blob/efe48ac7f3fdd18f4c721820ff8eeab342e121af/docs/images/numericbridge-community.png) |
| AutoKernel | [Color mark](https://autokernel.cn/images/logo.png) |
| Shenzhen Research Institute of Big Data | [Color](https://www.sribd.cn/sites/default/files/2020-12/logo2.png) · [Light lettering](https://www.sribd.cn/sites/default/files/2020-12/%E7%BD%91%E7%AB%99logo%E7%99%BD%E5%AD%97.png) |
| Huawei | [Official logo package](https://e.huawei.com/en/documents/campaign/ekit/1cca454877d04c8abdbeed5257cf0a99), vertical marks with dark and light lettering |
