# Design guidelines

## De-slop My Design

Source: [De-slop My Design — AI Design No-Nos](https://deslopmydesign.com/no-nos).

### General: THINGS NOT TO DO
- Every hero uses an indigo/violet gradient on a white page. Pick a palette from a real reference style and commit to it; use gradients only where they mean something.
- One default sans for headings, body and buttons. Pair a characterful display face with a readable body font; match the type to the brand's mood.
- The same five-block landing page for every product. Design around the content: editorial spreads, bento grids, a single bold statement, a product demo.
- 🚀 ✨ 💡 sprinkled in headings and feature lists. Use one consistent icon set, custom illustrations, or none at all.
- Identical large radius and soft shadow on every card and button. Choose a shape language deliberately: sharp, pill, or mixed, and apply it with intent.
- Frosted glass panels over plain backgrounds where nothing shows through. Use blur only over rich imagery; otherwise solid surfaces read better.
- "Unlock your potential with our revolutionary AI-powered platform." Plus the usual suspects: elevate, seamless, supercharge, unleash, empower, next-generation, and "Welcome back, Sam ✨" on every screen. Write specific, concrete headlines about what the product does for whom.
- Every section is centered text in a narrow column. Use left-aligned text, asymmetric grids, and varied section layouts.
- "10,000+ happy customers" and stock-photo quotes from Jane D. Leave them out until real ones exist, or show real product proof.
- Light gray body text on white backgrounds. Meet WCAG AA contrast; let hierarchy come from size and weight, not faded color.
- bg-clip-text gradients on all headings. Reserve special treatments for one hero moment.
- Floating abstract 3D shapes with no relation to the product. Show the actual product, real photography, or purpose-made illustration.
- Uniform padding makes every section feel equally important. Use rhythm: tight groups, generous breaks, and deliberate density changes.
- Slate gray, default radius, default buttons. Retheme tokens: colors, fonts, radius, borders, to match a chosen style.
- The same thin-line icon library every AI-built site uses, straight out of the box. Pick an icon style that suits the brand, or customize stroke weight and corners so the icons feel like yours.
- "Get started" and "Learn more" side by side, same size, same weight. One clear main button; make the second option a quiet text link.
- A grid of rounded tiles as the automatic second section. Only use tiles when the content really comes in tile-sized pieces; otherwise let the layout follow the story.
- Huge but hairline-thin headline text, sometimes faded to low opacity. Give the headline enough weight and contrast to carry the page.
- Buttons filled with a two-tone gradient. Solid buttons in the brand color; save gradients for one deliberate moment, if any.
- Flawless smiling faces that could belong to any company. Real photos of real people, or no people at all.
- A struck-through price next to a loud discount badge that sits on the pricing card forever. Show the real price plainly; only show a discount badge for a real, time-limited offer.
- A row of shouty all-caps phrases separated by ✦ sparkles, often running as a strip or ticker. Let one clear headline do the work; if you need a short list, set it in normal case with plain separators.
- Three pricing cards with the middle one raised, highlighted and tagged "Most popular" by default. Lay out the plans evenly; only highlight one when you actually know it's the one most people pick.
- A newsletter pop-up, a chat bubble, a back-to-top button and a floating badge all following you down the page. Keep only the navigation fixed (plus one action bar on phones); put the newsletter signup in the footer.
- Form fields where the only hint is grey text inside the box, which disappears as soon as you start typing. Give every field a visible label above it that stays put, like "Email" or "Arrival date".
- "Book a call" in the nav, twice in the hero and again in a banner, all visible at once. Show the main button once in the nav and once in the hero, and at most two buttons in the hero.
- A "Trusted by" strip of logos the AI drew itself: wobbly look-alikes of real brands, or companies that don't exist. Only show logos of real clients, using their official files. No clients yet? Leave the strip out.
- Every card's description chopped off mid-sentence with "…" so all the cards line up. Write shorter text that fits, or let each card grow to fit its words. Never cut off the part people need to read.
- "Acme Inc", "Jane Doe", "you@example.com" and a copyright year that's long gone, still sitting on the live site. Before you publish, look through every page for placeholder names, emails and dates, and swap in your own.
- Every card, icon and badge gets its own bright color, so the page looks like a packet of felt-tip pens and no color means anything. Pick one main color, one supporting color and one accent, and use them roughly 60/30/10. Give the accent a job, like the main button.
- Pulsing "Active", "Live" or "Verified" chips that never change, or that nothing actually checks. Only show a status when it can change and you're showing the real thing. If it's always true, leave it out.
- Icons, bullets and list text sitting a few pixels off each other, so every row looks slightly drunk. Line every icon up with the middle of its first line of text, and keep the same gap between icon and text on every row.
- "// features" or "/* about us */" above the headings of a site that has nothing to do with code. Write a plain heading. Save code styling for actual code.
- "Built with React and Tailwind", "Powered by AI" or a slogan like "one campus. one app.": words that came from the chat that built the site, not from the business. Read every line as a customer would. If it describes how the site was made instead of what you do for them, cut it.
- A giant hero headline with half the words in black and the rest in a bright accent color or a gradient. Keep the headline one color. To make a word stand out, make it bolder or cut the words around it.
- A tagline under the logo, an explaining line under every heading, and text telling people how to read the page or fill in an obvious field. Cut every sentence that repeats the heading or says nothing new. If the heading is clear, let it stand alone.
- Label, heading, paragraph, "Learn more" button, then the same again all the way down the page. Shape each section to fit what it says: a list here, a picture there, one bold line. Give each button words that say where it goes.
- An arrow icon on every link, card and button, often in two or three different styles. Keep arrows for the one or two links that really go somewhere, and use one arrow style.
- A 3D render in the hero, flat cartoon people further down and a stock photo after that. Choose one picture style for the whole site, ideally one that shows what you actually do, and stick to it.
- A hand-drawn marker or squiggle underline under one word of the headline. Let the headline stand on its own. To stress a word, make it heavier or larger, once at most.
- A spotlight that chases your cursor everywhere it goes. I didn't ask to be followed home. Let the page stay put while people move their mouse. Save hover effects for things they can click.

#### Before you say it's done, check
- On a phone (390px wide): nothing scrolls sideways, the main button is easy to find, and buttons and links are big enough to tap (at least 44px).
- At first glance: someone can tell what the page is for and what to click within five seconds.
- Colour: nothing relies on colour alone to make sense, so it still works in grayscale. Text is readable against its background (at least 4.5:1), including text on photos and coloured buttons.
- Empty and error moments: a failed form shows a clear message and keeps what was typed, and anything that can be empty shows something useful instead of a blank space.
- Keyboard: every button and link can be reached with Tab, and you can see which one is selected.
Then tell me what you checked and what you couldn't check.

### Design checks: THINGS NOT TO DO
- [Identical card rows] Do not build a page from repeated same-size icon, heading and text cards. Let real content determine the layout and vary the visual hierarchy.
- [Decorative hero metric] Do not use a big-number, small-label and supporting-stats block as generic hero decoration, and do not make numbers count up as they scroll into view. Use meaningful product evidence and only real relevant metrics, shown as they are.
- [Decorative blur] Do not add frosted glass or blur purely for decoration. Use a solid surface unless translucency supports the composition.
- [Large pill shapes] Do not make large elements pill-shaped. Reserve pills for small buttons and tags; prefer card radii around 12–16px when appropriate to the style.
- [Filler charts] Do not fill empty space with meaningless sparklines, progress rings or soft rounded boxes. Show real content or leave useful breathing room.
- [Decorative monospace] Do not use monospace merely to look techy when there is no code or data. Choose typography for the subject and reading task.
- [Default headline fonts] Do not default to Impact, Arial Black or a standard system sans for headlines. Choose a deliberate headline font that fits the brand.
- [Mixed icon styles] Do not mix icon styles or use emoji as interface icons. Use one cohesive icon set with a consistent line weight.
- [Fake doodles and grain] Do not add fake hand-drawn doodles or fake grain texture as generic decoration. Use genuine source imagery or purpose-made artwork; assess deliberate mixed-media direction in context.
- [Photo shape frames] Do not frame a photo subject in arbitrary circle or shape cut-outs. Use a proper subject cut-out or an intentional clean crop.
- [Unmotivated light or dark mode] Do not choose light or dark mode just because this category of site usually does. Choose the viewing mode for the audience, content and environment; do not infer intent from a screenshot.
- [Scattered animation] Do not scatter lots of different effects through the sections. Pick one kind of motion and use it consistently: the same well-timed effect across the page ties it together. Respect reduced-motion preferences. A still screenshot cannot verify animation.
- [Overused font] Do not default to Inter, Roboto, Fraunces, Geist, Instrument Serif, Plus Jakarta Sans or Space Grotesk as the typeface. Choose fonts to suit the brand, not by default. Do not infer a font name from a screenshot unless it is clearly identifiable.
- [Headings barely bigger than the text] Avoid heading and body sizes too close together (within 1.25x at every step). Give heading levels a clear size and weight hierarchy; avoid steps within 1.25× throughout.
- [Giant italic serif headline] Avoid setting the whole hero headline in a huge italic serif. One or two accent words in an italic serif inside an otherwise upright headline are a deliberate choice, not this problem: never flag them or call the headline an italic serif headline. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Letters squashed together] Avoid letters squeezed so tight it hurts reading. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Small pill above the headline] Avoid a tiny uppercase label or pill above a huge hero headline. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Tiny label above the heading] Avoid a small, spaced-out uppercase label on its own line above a heading. Banned outright. Do not put a small spaced uppercase label on its own line above a heading; put necessary context in the heading or supporting text.
- [Numbers on every section] Avoid small numbers beside repeated section headings, especially numbers that start with a zero (01, 02, 03) or a huge faded number behind a section. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [The AI color palette] Avoid purple or violet gradients, cyan on dark, or flat neon on dark. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Cream by default] Avoid a warm cream or beige page background as the default "tasteful" look. Choose background color for the brand and viewing context, not a default tasteful cream look. Preserve deliberately chosen collage or editorial styling.
- [Gradient text] Avoid gradient fill on text, especially headings and numbers. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Glowing shadows] Avoid colored glow shadows, especially on dark backgrounds. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Colored haze on a dark page] Avoid a colored radial glow washed over a dark page. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Glow behind the hero] Avoid an accent-colored haze floating behind the hero. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Colored stripe along one edge] Avoid a thick colored border down one side or along the top edge of a card. It's one of the most recognizable AI tells. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Thick border on a rounded card] Avoid a thick accent border on a rounded card, fighting the curve. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Cards inside cards] Avoid cards inside cards. Flatten the layout; reserve cards for individual repeated items or genuinely framed tools.
- [An icon in a box above every heading] Avoid a small rounded-square icon above a heading, the classic feature-card template. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [The same gap everywhere] Avoid the same spacing everywhere. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Hairline border, big soft shadow] Avoid hairline border plus a wide soft shadow across a row of cards. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Stripes for no reason] Avoid decorative repeating stripes as a background. Use stripes only for a clear visual purpose, not filler.
- [Illustrations made of basic shapes] Avoid a big illustration built from basic shapes. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Bouncy animation] Avoid bouncy or elastic animation. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Pulsing dot] Avoid a pulsing "live" dot that isn't showing live data. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [A blinking cursor with nothing to type] Avoid a blinking cursor in the hero where there's nothing to type in. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Text that scrolls by itself] Avoid content that scrolls by itself, non-stop. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Blob-shaped photos] Avoid blob or torn-edge shapes cut into images or sections. Prefer a proper subject cut-out or a clean image crop; do not penalise deliberate mixed-media collage.
- [A photo buried under a dark layer] Avoid a photo hidden under a near-solid overlay or faded almost to nothing. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Chunky offset shadow] Avoid a sharp shadow offset 4px or more (fine if the design is deliberately neobrutalist). Use hard offset shadows only when the whole design is deliberately neobrutalist; otherwise use restrained elevation or borders.
- [Cards cut off at the screen edge] Avoid cards in a sideways scroller jammed against the edge, corners cut off. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Text hidden behind things] Avoid text hidden behind another element or other text. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [A lopsided first screen] Avoid a first screen where one column runs far below the fold while the column beside it fits. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Text crammed against the edge] Avoid text too close to a border or colored box edge (aim for 12–16px). Give text around 12–16px of breathing room from a box edge.
- [Text touching the side of the screen] Avoid body text touching the side of the screen. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Text spilling out of its box] Avoid text spilling out of its box. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [The same words over and over] Avoid the same words three or more times in one card. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Lines too long to read] Avoid lines longer than about 80 characters (aim for 65–75). Aim for about 65–75 characters per body line; flag lines over about 80 when visibly apparent.
- [Lines packed too close] Avoid line spacing below 1.3. Use body line spacing of at least 1.3; do not invent measured values from a screenshot.
- [Headings floating between sections] Avoid headings with no more space above than below them. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Justified text full of gaps] Avoid narrow justified text with gaps running through it. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [One word all alone on the last line] Avoid one word alone on a paragraph's last line. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [A headline broken in the wrong place] Avoid a headline whose lines break in the middle of a phrase, leaving a word stranded on a line of its own (for example 'who' at the end of one line, 'likes' alone on the next, then 'asking questions'). It often happens when the accent words are forced onto their own line. Break lines where the meaning breaks and keep phrases together. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Headings in different fonts] Avoid headings in two or more different main fonts on one page, for example a clean sans for the top headline and a different heavy font for the section headings. Pick one headline font and use it for every heading; an accent font for a word or two is fine. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Little line under the heading] Avoid a short decorative line or bar under a heading, a big number or a section label, or a short dash in front of a label, when it is shorter than the text and lines up with nothing. A line that divides sections or runs the full width of its content is fine. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [A lopsided headline] Avoid a heading whose last line is much shorter than the one above. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Paragraphs in CAPITALS] Avoid long passages of body text in capitals. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Letters spaced too far apart] Avoid body text with letters spaced too far apart. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Gray on color] Avoid gray text on a colored background. Tint secondary text from the background hue while maintaining readable contrast.
- [Text too faint to read] Avoid text too faint to pass accessibility contrast (4.5:1 for body text, 3:1 for large text). Meet 4.5:1 contrast for body text and 3:1 for large text. A screenshot can suggest low contrast, not establish an exact ratio.
- [Headings out of order] Avoid heading levels that jump, like H1 straight to H3. Keep semantic heading levels consecutive; this requires markup inspection and cannot be established from a screenshot.
- [Tiny text] Avoid body text under 12px (16px is ideal). Use body text at 16px where practical, never below 12px; do not pretend to measure CSS pixels from an image.
- [Tiny buttons and labels] Avoid buttons, links, menus or labels under 11px. Keep buttons, links, menus and labels at least 11px and comfortably readable.
- [Corners and shadows that don't agree] Do not give buttons, cards, images and the hero each a different corner rounding, or put shadows on some cards and not on others of the same kind. Pick two or three corner sizes by element size and one shadow rule (none, or one kept for things that float), and use them everywhere.
- [Borrowed stock photo] Look at the main photo at the very top of the page: the big picture behind or beside the first headline. Raise one finding about it ONLY when it is clearly a generic stock scene that could sit on any business's website and has nothing to do with this one: posed smiling people round a laptop, a handshake, a family in front of a house that isn't obviously theirs, a generic office or desk-with-a-plant shot, a city skyline with glowing network lines, or people who obviously look AI-generated. Never flag a photo that plausibly shows the actual owner, team, product, place or work, even when it is professionally shot, styled or polished: a portrait of the person the site is about, their food, their shop, their products or their studio is theirs. If you are not sure, leave it alone. Photos further down the page are not part of this rule. When you do flag it: priority Low; the title and gist say what makes it look borrowed (what is in it and why it could be anyone's); the evidence tells the reader directly, as "you", that if the photo really is yours you can ignore this one; the fix is to swap it for a real photo of them, their work, their place or their customers (a good phone photo beats a borrowed one). Never call it the "hero" or "hero image" in any field: say "the photo at the top".
- [Spinning gradient border] Avoid a rainbow or multi-color gradient border round a card or button, especially one that spins or travels round the edge on a loop. In the picture it shows as a border that changes color along its length; the motion facts say when one spins. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Shimmer across buttons] Avoid a sheen or band of light that sweeps across buttons, pills or badges on a loop. A still picture rarely shows it, so raise it only when the motion facts report a shimmer sweep or a light streak is clearly caught across a button. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [Tech grid on a dark page] Avoid faint grid or dot-grid lines across a dark background together with glowing colored orbs or haze, the stock AI-startup backdrop. Raise it only when all three are there at once: a dark page, grid lines and a colored glow. Graph paper, grids and dot patterns on light pages, in collage or print-inspired designs, or as a clear part of the brand are not this problem.
- [Headings in spaced-out capitals] Avoid headings, headlines, section labels or a line above a heading set in all capitals, especially widely letter-spaced ones. A bold all-caps headline that is clearly part of the brand's style (poster, brutalist or sports looks) is not this problem. Buttons and short navigation labels in capitals are fine and are not this problem. Use a deliberate, content-led alternative; preserve intentional brand styling and assess only visible evidence.
- [One italic word in the headline] One or two words in an italic serif inside an otherwise upright headline is a mild habit that has become very common on AI-built sites. It is not a serious fault and not the giant-italic-serif problem: mention it at most once, as a Low-priority finding or a passing line, and never let it alone pull the grade down. Leave it out when the rest of the type is clearly considered.

#### Before you say it's done, check
- On a phone (390px wide): nothing scrolls sideways, the main button is easy to find, and buttons and links are big enough to tap (at least 44px).
- At first glance: someone can tell what the page is for and what to click within five seconds.
- Colour: nothing relies on colour alone to make sense, so it still works in grayscale. Text is readable against its background (at least 4.5:1), including text on photos and coloured buttons.
- Empty and error moments: a failed form shows a clear message and keeps what was typed, and anything that can be empty shows something useful instead of a blank space.
- Keyboard: every button and link can be reached with Tab, and you can see which one is selected.
Then tell me what you checked and what you couldn't check.

### ChatGPT: THINGS NOT TO DO
- Do not add a warm yellow or sepia color cast. Use neutral daylight and neutral white balance. Check that whites are actually white, shadows stay neutral rather than muddy brown, and skin tones look natural.
- Do not use golden-hour light. Use soft daylight, like a bright shop window in the morning.
- Do not make photos glossy, flawless or artificially staged. Make it look like a real photo, with believable texture and natural imperfections.
- Do not add watercolor decorations. Use undecorated surfaces or references appropriate to the chosen visual style.
- Do not use slanted, handwritten-style fonts. Use upright, readable typography with a deliberate heading and body pairing.
- Do not place words inside photographs. Flyers and posters are exceptions and may contain words. Keep photo content free of text; put captions in the surrounding layout.

#### Before you say it's done, check
- On a phone (390px wide): nothing scrolls sideways, the main button is easy to find, and buttons and links are big enough to tap (at least 44px).
- At first glance: someone can tell what the page is for and what to click within five seconds.
- Colour: nothing relies on colour alone to make sense, so it still works in grayscale. Text is readable against its background (at least 4.5:1), including text on photos and coloured buttons.
- Empty and error moments: a failed form shows a clear message and keeps what was typed, and anything that can be empty shows something useful instead of a blank space.
- Keyboard: every button and link can be reached with Tab, and you can see which one is selected.
Then tell me what you checked and what you couldn't check.

### Claude: THINGS NOT TO DO
- Do not default to an off-white background with everything centered. Choose a brand-specific background and a content-led layout with deliberate alignment.
- Do not use pill-shaped buttons. Use straight or subtly rounded corners, consistently.
- Do not add orange arrows. Use a restrained, consistent navigation icon treatment that fits the brand.
- Do not default to Inter for the entire interface. Choose typography that reflects the product's personality.
- Do not fall back to purple gradients on white backgrounds. Use a deliberate palette and reserve gradients for a specific purpose.

#### Before you say it's done, check
- On a phone (390px wide): nothing scrolls sideways, the main button is easy to find, and buttons and links are big enough to tap (at least 44px).
- At first glance: someone can tell what the page is for and what to click within five seconds.
- Colour: nothing relies on colour alone to make sense, so it still works in grayscale. Text is readable against its background (at least 4.5:1), including text on photos and coloured buttons.
- Empty and error moments: a failed form shows a clear message and keeps what was typed, and anything that can be empty shows something useful instead of a blank space.
- Keyboard: every button and link can be reached with Tab, and you can see which one is selected.
Then tell me what you checked and what you couldn't check.

### Gemini THINGS NOT TO DO
- Do not use clipart. Use real photography or cohesive, purpose-made artwork.
- Do not crowd the design with text. Keep the text on the design to a few words.
- Do not include the visible Gemini sparkle logo in the final composition where export settings permit. In Gemini Apps, use Settings → Media Watermark to turn off the visible mark when available, or crop the visible corner mark out of the composition. This does not remove invisible SynthID or Content Credentials.

#### Before you say it's done, check
- On a phone (390px wide): nothing scrolls sideways, the main button is easy to find, and buttons and links are big enough to tap (at least 44px).
- At first glance: someone can tell what the page is for and what to click within five seconds.
- Colour: nothing relies on colour alone to make sense, so it still works in grayscale. Text is readable against its background (at least 4.5:1), including text on photos and coloured buttons.
- Empty and error moments: a failed form shows a clear message and keeps what was typed, and anything that can be empty shows something useful instead of a blank space.
- Keyboard: every button and link can be reached with Tab, and you can see which one is selected.
Then tell me what you checked and what you couldn't check.
