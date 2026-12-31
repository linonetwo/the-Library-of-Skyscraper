use super::*;
use sha2::Digest;

const PATH: &str = "/api/seasons/test-0/settlement";

// Use the same seat derivation as a second device. The retired fixture below
// goes through the authority's real checkpoint loader and report sealing.
fn seat(season: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(&[2; 32]).unwrap();
    mac.update(format!("arena-season-seat-v1\n{season}\n{ACCOUNT}").as_bytes());
    B64.encode(mac.finalize().into_bytes())
}

#[test]
fn archived_account_receipt_survives_concurrent_claims_crash_rotation_and_report_repair() {
    let dir = std::env::temp_dir().join(format!("arena-receipt-{}", uuid::Uuid::new_v4()));
    let root = dir.join("seasons/test");
    let server = edge(&dir, 1);
    let season = current(&server);
    let (status, original) = signed_join(&server, &season, 1, ACCOUNT);
    assert_eq!(status, 200);
    assert_eq!(original["token"], seat(&season));
    let live = format!("/api/seasons/{season}/settlement");
    assert_eq!(
        signed(&server, 1, ACCOUNT, "POST", &live, Value::Null).0,
        409
    );
    server.stop();

    // Freeze only the isolated fixture under an expired, canonical schedule ID.
    let mut game: Value =
        serde_json::from_slice(&fs::read(root.join(format!("{season}.json"))).unwrap()).unwrap();
    let world = &mut game["world"];
    let digest = format!("{:x}", Sha256::digest(seat("test-0")));
    world["season"]["id"] = json!("test-0");
    world["season"]["opensAt"] = json!(0);
    world["season"]["endsAt"] = json!(600);
    world["tick"] = json!(600);
    world["tickets"] = json!({(digest.clone()):"p1"});
    world["teams"]["p1"]["player"]["score"] = json!(15);
    world["teams"]["p1"]["report"]["delivered"] = json!(15);
    fs::write(root.join("test-0.json"), serde_json::to_vec(&game).unwrap()).unwrap();
    let server = edge(&dir, 1);
    let read = |account| signed(&server, 1, account, "GET", PATH, Value::Null);
    assert_eq!(
        server.request("POST", PATH, &seat("test-0"), Value::Null).0,
        401
    );
    assert_eq!(
        signed(&server, 3, ACCOUNT, "POST", PATH, Value::Null).0,
        401
    );
    assert_eq!(read("stranger").0, 404);
    assert_eq!(
        signed(&server, 1, ACCOUNT, "POST", PATH, json!({"amount":10})).0,
        400
    );
    let (status, preview) = read(ACCOUNT);
    assert_eq!(status, 200, "{preview}");
    assert_eq!(preview["state"], "pending");
    assert_eq!(preview["score"], 15);
    let records = root.join("test-0.receipts");
    let receipt_id = preview["receiptId"].as_str().unwrap();
    let evidence_id = preview["evidenceId"].as_str().unwrap();
    let tag = format!("\"{receipt_id}.{evidence_id}\"");
    for stale in [
        format!("\"changed.{evidence_id}\""),
        format!("\"{receipt_id}.revised\""),
    ] {
        assert_eq!(
            signed_with_match(&server, 1, ACCOUNT, "POST", PATH, Value::Null, Some(&stale)).0,
            412
        );
    }
    assert!(!records.exists());
    assert_eq!(read(ACCOUNT).1, preview);
    assert!(!records.exists());
    // Simulate a storage outage; no acknowledgement before durable publication.
    fs::write(&records, b"not a directory").unwrap();
    assert_eq!(
        signed(&server, 1, ACCOUNT, "POST", PATH, Value::Null).0,
        503
    );
    fs::remove_file(&records).unwrap();
    assert_eq!(read(ACCOUNT).1, preview);
    let start = Barrier::new(12);
    let replies = thread::scope(|s| {
        let jobs: Vec<_> = (0..12)
            .map(|_| {
                s.spawn(|| {
                    start.wait();
                    signed_with_match(&server, 1, ACCOUNT, "POST", PATH, Value::Null, Some(&tag))
                })
            })
            .collect();
        jobs.into_iter()
            .map(|job| job.join().unwrap())
            .collect::<Vec<_>>()
    });
    assert!(replies.iter().all(|r| r == &replies[0]));
    let (status, receipt) = &replies[0];
    assert_eq!(*status, 200);
    assert_eq!(receipt["state"], "claimed");
    assert!(receipt["claimedAt"].is_u64());
    assert_eq!(receipt["receiptId"], preview["receiptId"]);
    assert_eq!(receipt["evidenceId"], preview["evidenceId"]);
    assert_eq!(fs::read_dir(&records).unwrap().count(), 1);
    let file = records.join(receipt["receiptId"].as_str().unwrap());
    let saved = fs::read_to_string(&file).unwrap();
    for secret in [ACCOUNT, &seat("test-0"), &digest] {
        assert!(!saved.contains(secret) && !receipt.to_string().contains(secret));
    }
    server.crash();
    let results = root.join("test-0.results");
    fs::write(&results, b"{").unwrap();
    let server = edge(&dir, 3);
    assert_eq!(
        signed_with_match(&server, 3, ACCOUNT, "POST", PATH, Value::Null, Some(&tag)),
        replies[0]
    );
    for method in ["GET", "POST"] {
        assert_eq!(
            signed(&server, 3, ACCOUNT, method, PATH, Value::Null),
            replies[0]
        );
    }
    server.stop();

    // A consistent correction must never silently reissue a second receipt.
    let mut changed: Value = serde_json::from_slice(&fs::read(&results).unwrap()).unwrap();
    changed["cards"][&digest]["score"] = json!(16);
    changed["cards"][&digest]["breakdown"]["deliveries"] = json!(16);
    changed["cards"][&digest]["report"]["delivered"] = json!(16);
    changed["standings"][0]["score"] = json!(16);
    fs::write(&results, serde_json::to_vec(&changed).unwrap()).unwrap();
    let server = edge(&dir, 3);
    let (_, blocked) = signed(&server, 3, ACCOUNT, "POST", PATH, Value::Null);
    assert_eq!(blocked["state"], "blocked");
    assert_eq!(blocked["evidenceId"], receipt["evidenceId"]);
    assert_ne!(blocked["currentEvidenceId"], receipt["evidenceId"]);
    assert_eq!(fs::read_to_string(&file).unwrap(), saved);
    fs::write(&file, b"{").unwrap();
    assert_eq!(
        signed(&server, 3, ACCOUNT, "POST", PATH, Value::Null).0,
        503
    );
    assert_eq!(fs::read(&file).unwrap(), b"{");
    server.stop();
    fs::remove_dir_all(dir).unwrap();
}
