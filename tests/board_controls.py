"""Public controls used by the Studio browser regression tests."""
from urllib.parse import urljoin

from playwright.sync_api import expect


def method_items(page, skill):
    return page.locator(f'#board-items .board-item[data-skill="{skill}"]')


def choose_from_library(page, skill):
    page.locator('[data-board-tool="method"]').click()
    library = page.locator("#board-library")
    expect(library).to_be_visible()
    library.locator(f'[data-skill="{skill}"]').click()
    expect(library).to_be_hidden()


def open_item(item):
    # Focusing a brick also reveals it when the camera is zoomed in on another region.
    item.press("Enter")


def open_utility(page, key):
    names = {"goal":"Research goal", "results":"Results", "study":"Study book", "findings":"Study findings"}
    item = page.locator('#board-items .board-item[data-kind="utility"]').filter(has_text=names[key]).first
    if not item.count():
        choose_from_library(page, "utility/" + key)
        expect(item).to_be_attached()
    open_item(item)


def select_item(item):
    item.press("Space")
    expect(item).to_have_attribute("data-selected", "true")


def run_control(page, item, scope):
    select_item(item)
    control = page.locator(f'#board-actions [data-run-scope="{scope}"]')
    expect(control).to_be_visible()
    return control


def run_item(page, item, scope="method"):
    control = run_control(page, item, scope)
    control.click()
    return control


def run_method(page, skill, index=0):
    return run_item(page, method_items(page, skill).nth(index))


def run_folder(page, index=0):
    folders = page.locator('#board-items [data-kind="folder"]')
    return run_item(page, folders.nth(index), "folder")


def add_method(page, skill, source):
    items = method_items(page, skill)
    count = items.count()
    origin = (page.locator('#board-items [data-kind="folder"]') if source == "folder"
              else method_items(page, source)).first
    select_item(origin)
    page.locator("#board-actions").get_by_role("button", name="Add brick", exact=True).click()
    library = page.locator("#board-library")
    library.locator(f'[data-skill="{skill}"]').click()
    expect(items).to_have_count(count + 1)
    return items.last


def open_saved_interview(page, board_url, *, audio=False):
    """Open a saved interview with the manual review and analysis steps already on its board."""
    page.goto(urljoin(board_url, "source.js"))
    page.evaluate("""async withAudio => {
        const {openLocalStudy} = await import('./local-study.js');
        const {createStudy} = await import('./study.js');
        const {loadSample} = await import('./source.js');
        const study = createStudy();
        const local = await openLocalStudy(study, {createInitial: async () => {
            study.board.openFiles = false;
            study.title = 'Station interview study';
            const {addItem} = await import('./board-model.js');
            addItem(study.board, {kind:'section',title:'Interview analysis',color:'mint'},
                {x:-96,y:-96,width:1300,height:550});
            addItem(study.board, {kind:'note',text:'When does the platform number change?',color:'gold'},
                {x:700,y:316,width:205,height:128});
            const interview=study.addInterview({name:'Station interview', sources:await loadSample(), initial:true});
            if (withAudio) interview.kit.add("audio", "video");
        }});
        if (!await local.flush()) throw Error("Could not save interview fixture.");
        local.dispose();
        study.dispose();
    }""", audio)
    page.goto(board_url)
