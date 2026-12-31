use super::*;
use axum::http::HeaderValue;

const SEASON: &str = "test-120";
const SUBJECT: &str = "issuer:user-7";
// Independent Node crypto.createHmac('sha256', Buffer.alloc(32, 1)) fixture.
fn headers() -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert(ACCOUNT, HeaderValue::from_static(SUBJECT));
    headers.insert(TIMESTAMP, HeaderValue::from_static("150"));
    headers.insert(
        SIGNATURE,
        HeaderValue::from_static("FM0B_IY2y6nnYwqUrRMcyQf-hXbFSlzcgOamQocizJY"),
    );
    headers
}

#[test]
fn edge_matches_node_and_rejects_spoofed_stale_or_ambiguous_assertions() {
    let edge = Identity::Edge {
        edge: [1; 32],
        seat: [2; 32],
    };
    let request = headers();
    let token = edge.issue(SEASON, &request, 150).unwrap();
    assert_eq!(token, "EMzeNTwrUu40kzIItGi-_xE0wDNtM5d9_7EBKZOooMU");
    let denied = |season: &str, headers: &HeaderMap, now| {
        let err = edge.issue(season, headers, now).unwrap_err();
        assert_eq!(err.0, StatusCode::UNAUTHORIZED);
        assert!(!err.1.0.to_string().contains(SUBJECT));
    };
    denied("test-0", &request, 150);
    denied(SEASON, &request, 181);
    denied(SEASON, &request, 119);
    denied(SEASON, &HeaderMap::new(), 150);
    for key in [ACCOUNT, TIMESTAMP, SIGNATURE] {
        let mut missing = headers();
        missing.remove(key);
        denied(SEASON, &missing, 150);
        let mut duplicate = headers();
        duplicate.append(key, request[key].clone());
        denied(SEASON, &duplicate, 150);
    }
    for (field, value) in [
        (ACCOUNT, "issuer:user-8"),
        (ACCOUNT, "a,b"),
        (TIMESTAMP, "151"),
        (TIMESTAMP, "+150"),
        (SIGNATURE, "not-valid"),
    ] {
        let mut tampered = headers();
        tampered.insert(field, HeaderValue::from_static(value));
        denied(SEASON, &tampered, 150);
    }
}

#[test]
fn settlement_methods_and_join_require_separate_proofs_for_the_same_seat() {
    let edge = Identity::Edge {
        edge: [1; 32],
        seat: [2; 32],
    };
    let seat = edge.issue(SEASON, &headers(), 150).unwrap();
    // Independent Node createHmac fixtures; no real subjects or service keys.
    for (claim, signature) in [
        (false, "mYxHRBcJuNRbqaARbK7Ohq10NywffWeh_C902sLj4EM"),
        (true, "sJ4r8MI7cur2Z38Jk-H4KNmsZpNlubKDC4e8-YYYVcw"),
    ] {
        let mut h = headers();
        assert!(edge.settlement_seat(SEASON, &h, 150, claim).is_err());
        h.insert(SIGNATURE, HeaderValue::from_static(signature));
        assert_eq!(edge.settlement_seat(SEASON, &h, 150, claim).unwrap(), seat);
        assert!(edge.issue(SEASON, &h, 150).is_err());
        assert!(edge.settlement_seat(SEASON, &h, 150, !claim).is_err());
        assert!(edge.settlement_seat("test-0", &h, 150, claim).is_err());
        assert!(
            Identity::Anonymous
                .settlement_seat(SEASON, &h, 150, claim)
                .is_err()
        );
    }
}

#[test]
fn anonymous_remains_random_and_bound_storage_cannot_silently_change_identity() {
    let root = env::temp_dir().join(format!("arena-identity-{}", Uuid::new_v4()));
    fs::create_dir(&root).unwrap();
    let anon = Identity::configure(&root, None, None).unwrap();
    let issue = || anon.issue(SEASON, &HeaderMap::new(), 150).unwrap();
    assert_ne!(issue(), issue());
    assert!(anon.issue(SEASON, &headers(), 150).is_err());
    assert!(fs::read_dir(&root).unwrap().next().is_none());
    let signing = Some([1; 32]);
    let recovery = Some([2; 32]);
    for (a, b) in [(signing, None), (None, recovery), (signing, signing)] {
        assert!(Identity::configure(&root, a, b).is_err());
    }
    Identity::configure(&root, signing, recovery).unwrap();
    Identity::configure(&root, Some([3; 32]), recovery).unwrap();
    assert!(Identity::configure(&root, None, None).is_err());
    assert!(Identity::configure(&root, signing, Some([4; 32])).is_err());
    fs::remove_dir_all(root).unwrap();
}
