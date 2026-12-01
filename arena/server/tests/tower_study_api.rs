//! Real isolated binary + HTTP. Never contacts a deployment or creates a match.
use serde_json::Value;
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpStream},
    process::{Child, Command, Stdio},
    time::Duration,
};
struct StudyServer {
    child: Child,
    address: SocketAddr,
    directory: std::path::PathBuf,
}
impl StudyServer {
    fn start(enabled: bool) -> Self {
        let directory =
            std::env::temp_dir().join(format!("tower-study-api-{}", uuid::Uuid::new_v4()));
        let mut child = Command::new(env!("CARGO_BIN_EXE_skyscraper-arena-server"))
            .env("ARENA_DATA_DIR", &directory)
            .env("ARENA_BIND_ADDR", "127.0.0.1")
            .env("ARENA_PORT", "0")
            .env("ARENA_TOWER_STUDY", if enabled { "1" } else { "0" })
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut output = BufReader::new(child.stdout.take().unwrap());
        let address = loop {
            let mut line = String::new();
            assert!(output.read_line(&mut line).unwrap() > 0);
            if let Some(address) = line
                .trim()
                .strip_prefix("Arena authority listening on http://")
            {
                break address.parse().unwrap();
            }
        };
        Self {
            child,
            address,
            directory,
        }
    }
    fn request(&self, method: &str, path: &str, auth: &str) -> (u16, String) {
        let mut stream = TcpStream::connect(self.address).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        write!(stream,"{method} {path} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {auth}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",self.address).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        let (head, body) = response.split_once("\r\n\r\n").unwrap();
        (
            head.split_whitespace().nth(1).unwrap().parse().unwrap(),
            body.into(),
        )
    }
}
impl Drop for StudyServer {
    fn drop(&mut self) {
        self.child.kill().ok();
        self.child.wait().ok();
        std::fs::remove_dir_all(&self.directory).ok();
    }
}
#[test]
fn explicit_gate_and_real_http_return_only_held_public_fixture() {
    const PATH: &str = "/api/studies/tower/well-m0";
    let off = StudyServer::start(false);
    assert_eq!(off.request("GET", PATH, "").0, 404);
    let on = StudyServer::start(true);
    let (status, body) = on.request("GET", PATH, "");
    assert_eq!(status, 200);
    let dto: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(dto["kind"], "towerStudy");
    assert_eq!(dto["viewScope"], "public-fixture");
    let hash = dto["geometryHash"].as_str().unwrap();
    assert_eq!(
        hash,
        "d785052b51a2343edb1f2ffe8ad5794665852bf9aa91c8dd8bdcf143d3dc778d"
    );
    assert_eq!(dto["mapInstanceId"], format!("study:well-m0:{hash}"));
    assert_eq!(dto["subjectPoses"].as_array().unwrap().len(), 4);
    assert_eq!(
        body,
        on.request(
            "GET",
            &format!("{PATH}?seed=999&sessionId=unrelated"),
            "unrelated-token"
        )
        .1
    );
    assert_eq!(on.request("POST", PATH, "").0, 405);
    assert_eq!(on.request("GET", "/api/studies/tower/other", "").0, 404);
    assert!(
        dto.get("token").is_none() && dto.get("seed").is_none() && dto.get("sessionId").is_none()
    );
}
