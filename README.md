# Bedrock studio

Bedrock is an experimental toolkit for making research methods reproducible and usable by researchers, applications and AI agents. Its first use case is multimodal interview analysis.

## Researcher workspace

Studio is the proposed experimentation workspace. The first design exercise is to inspect a methodological claim, open the supporting passage and record a review in the skill’s methodology file. Browser execution of skills is a second use case. Synchronized interview layers and source-fragment review remain possible later studies.

[Project direction and status](https://github.com/bedrock-toolkit/project) · [First executable skill](https://github.com/bedrock-toolkit/skills) · [Shared principles](https://github.com/bedrock-toolkit/skills/blob/main/docs/principles.md) · [Experiments](https://github.com/bedrock-toolkit/skills/blob/main/docs/experiments.md)

## Brickbox discovery preview

Brickbox explores how UX researchers and designers could connect research methods. The landing page illustrates a proposed interview workflow. The [technical field guide](site/field-guide/) explains method compatibility, evidence links and the browser implementation. The [working kit](site/preview/) splits a fictional transcript into speaker turns and lets you keep a quote with its source. All three pages are static files in [site](site/).

For a local review, run `python3 -m http.server 3000 --directory site` from the checkout and open <http://localhost:3000/>. The kit is at [/preview/](site/preview/). Visitors to the hosted site only need a browser.

GitHub Pages is configured for Actions. The [publication workflow](.github/workflows/pages.yml) publishes only `site/` on changes to that directory or the workflow on `main`. After a successful deployment, the landing page is at <https://bedrock-toolkit.github.io/studio/> and the kit is at <https://bedrock-toolkit.github.io/studio/preview/>. A maintainer can rerun the workflow on `main` using **Actions → Publish Brickbox discovery preview → Run workflow**.

[Design decisions, review evidence and concept-test guide](docs/discovery.md)
