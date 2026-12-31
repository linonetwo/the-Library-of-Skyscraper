use super::*;
use crate::script_worker::ScriptWorkers;
use crate::seasons::{hall::walk::Landing, rules, schedule::Schedule};
use skyscraper_arena_server::{PublishedScript, SourceProject};

const FIRST: &str = "p1-gatherer";
const SECOND: &str = "p2-gatherer";

fn start() -> World {
    let mut w = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
    w.join("one".into());
    w.join("two".into());
    w
}

fn setup() -> (World, Hex) {
    let mut w = start();
    let room = Hex(4, 0)
        .near(2)
        .find(|&r| w.local_archive(r).is_some())
        .unwrap();
    for id in [FIRST, SECOND] {
        let a = w.actors.get_mut(id).unwrap();
        a.room_id = room;
        a.cargo = 5;
        for _ in 0..30 {
            a.walk_to(Landing::West);
        }
    }
    for t in w.teams.values_mut() {
        t.economy.income(5, 0);
    }
    (w, room)
}

#[test]
fn one_page_two_notebooks_expired_copies_cannot_renew_or_spend() {
    use Operation::*;
    let (mut w, room) = setup();
    assert_eq!(w.read_page(FIRST, room, ScanShelf), None);
    let first = w.pages_view("p1")["shelves"][0]["candidate"].clone();
    assert_eq!(first["expiresAtTick"], 120);
    assert!(first["recipe"].is_null());
    assert!(w.pages_view("p2")["shelves"][0]["candidate"].is_null());
    let copy = InvokePage {
        key: first["key"].as_str().unwrap().to_string(),
    };
    assert_eq!(
        w.read_page(SECOND, room, copy.clone()),
        Some("scanRequired")
    );
    w.tick = 20;
    assert_eq!(w.read_page(SECOND, room, ScanShelf), None);
    assert_eq!(w.pages_view("p2")["shelves"][0]["candidate"], first);
    assert_eq!(
        w.read_page(SECOND, room, copy.clone()),
        Some("identifyRequired")
    );
    assert_eq!(w.actors[SECOND].cargo, 5);
    assert_eq!(w.read_page(FIRST, room, IdentifyShelf), None);
    assert_eq!(w.read_page(FIRST, room, IdentifyShelf), None);
    assert_eq!(w.actors[FIRST].cargo, 2);
    w.tick = 59;
    assert_eq!(w.read_page(FIRST, room, copy.clone()), None);
    assert_eq!(w.pages_view("p1")["receipts"][0]["supplies"], 2);
    let mut w: World = serde_json::from_value(json!(w)).unwrap();
    w.tick = 60;
    assert_eq!(w.read_page(FIRST, room, copy.clone()), None);
    assert_eq!(w.pages_view("p1")["receipts"][0]["supplies"], 1);
    assert_eq!(w.actors[FIRST].cargo, 0);
    w.tick = 120;
    assert!(w.pages_view("p1")["shelves"][0]["candidate"].is_null());
    assert_eq!(w.read_page(SECOND, room, ScanShelf), None);
    assert_eq!(w.read_page(SECOND, room, copy), Some("pageChanged"));
    let failure = &w.pages_view("p2")["receipts"][1];
    assert_eq!(failure["submittedKey"], first["key"]);
    assert_ne!(failure["key"], first["key"]);
    assert!(failure["recipe"].is_null());
    assert_eq!(w.actors[SECOND].cargo, 5);
}

#[test]
fn the_experiment_receipt_retains_the_last_valid_recipe() {
    let (mut w, room) = setup();
    w.tick = 118;
    w.read_page(FIRST, room, Operation::ScanShelf);
    w.tick = 119;
    w.read_page(FIRST, room, Operation::IdentifyShelf);
    w.tick = 120;
    let pages = w.pages_view("p1");
    assert!(pages["shelves"][0]["candidate"].is_null());
    assert_eq!(pages["receipts"][0]["recipe"]["supplies"], 1);
    assert_eq!(pages["receipts"][0]["spent"]["cargo"], 3);
}

#[test]
fn ground_and_an_empty_hall_have_no_access_to_the_upper_shelf() {
    let (mut w, room) = setup();
    w.actors.get_mut(FIRST).unwrap().hall_step = None;
    assert_eq!(
        w.read_page(FIRST, room, Operation::ScanShelf),
        Some("notAtShelf")
    );
    let mut saved = json!(w);
    saved["layout"]["fill"] = json!(0);
    let mut w: World = serde_json::from_value(saved).unwrap();
    assert_eq!(w.pages_view("p2")["shelves"], json!([]));
    assert_eq!(
        w.read_page(SECOND, room, Operation::ScanShelf),
        Some("notAtShelf")
    );
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_TOOLCHAIN and ARENA_SCRIPT_RUNNER"]
async fn sdk_program_walks_up_the_stairs_and_produces_real_supplies() {
    use crate::seasons::turn::Change;
    let source = include_str!("../../../../script-sdk/examples/season-pages.ts");
    let project = SourceProject {
        files: [("main.ts".into(), source.into())].into(),
        entry: None,
    };
    let result = crate::script_toolchain::compile_project(&project)
        .await
        .unwrap();
    assert!(result["bundle"].is_object(), "{}", result["diagnostics"]);
    let workers = ScriptWorkers::default();
    let mut w = start();
    w.apply(Change::Publish(
        "p1".into(),
        Box::new(PublishedScript {
            project,
            bundle: result["bundle"].clone(),
        }),
    ));
    let mut used = false;
    for _ in 0..55 {
        let decisions = rules::run(&w, &workers).await;
        assert_eq!(decisions["p1"].error, None);
        let supplies = w.teams["p1"].economy_view()["supplies"].as_u64().unwrap();
        w.advance(decisions);
        let receipts = &w.pages_view("p1")["receipts"];
        if receipts[0]["action"] == "invokePage" {
            assert_eq!(receipts[0]["blockedReason"], Value::Null);
            assert_eq!(receipts[0]["spent"], json!({"cargo":1,"compute":1}));
            assert_eq!(w.actors[FIRST].cargo, 1);
            assert!(w.actors[FIRST].at_archive());
            assert_eq!(w.teams["p1"].economy_view()["supplies"], supplies + 2);
            let log = w.timeline("p1", Default::default());
            let last = log["frames"].as_array().unwrap().last().unwrap();
            assert_eq!(last["pageReceipts"], *receipts);
            used = true;
            break;
        }
    }
    assert!(
        used,
        "actor={:?}, book={}",
        w.actors[FIRST],
        w.pages_view("p1")
    );
}
