//! An optional edge assertion authorizes /join only. Downstream endpoints still
//! require a seat bearer; the existing ticket digest doubles as the seat index.
use crate::store::{Error, error};
use axum::http::{HeaderMap, StatusCode};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{self, Write},
    path::Path,
};
use uuid::Uuid;

#[cfg(test)]
mod tests;

const ACCOUNT: &str = "x-arena-account";
const TIMESTAMP: &str = "x-arena-timestamp";
const SIGNATURE: &str = "x-arena-signature";
const MAX_SKEW: u64 = 30;

fn unauthorized() -> Error {
    error(StatusCode::UNAUTHORIZED, "需要有效的战区代理身份")
}

fn one<'a>(headers: &'a HeaderMap, name: &str) -> Result<&'a str, Error> {
    let mut values = headers.get_all(name).iter();
    let value = values
        .next()
        .and_then(|v| v.to_str().ok())
        .ok_or_else(unauthorized)?;
    if values.next().is_some() {
        return Err(unauthorized());
    }
    Ok(value)
}

#[derive(Clone)]
pub(super) enum Identity {
    Anonymous,
    Edge { edge: [u8; 32], seat: [u8; 32] },
}

fn decode(value: &str) -> Option<[u8; 32]> {
    if value.len() != 43 {
        return None;
    }
    B64.decode(value).ok()?.try_into().ok()
}

fn key(name: &str) -> io::Result<Option<[u8; 32]>> {
    let Some(value) = env::var_os(name) else {
        return Ok(None);
    };
    value
        .to_str()
        .and_then(decode)
        .filter(|k| *k != [0; 32])
        .map(Some)
        .ok_or_else(|| {
            io::Error::other(format!(
                "{name}: expected 32 random bytes in unpadded base64url"
            ))
        })
}

impl Identity {
    /// Called after taking the schedule's writer lock. Changing the signing
    /// key is fine; losing the seat key must not silently create new seats.
    pub fn open(root: &Path) -> io::Result<Self> {
        Self::configure(
            root,
            key("ARENA_SEASON_EDGE_KEY")?,
            key("ARENA_SEASON_SEAT_KEY")?,
        )
    }

    fn configure(root: &Path, edge: Option<[u8; 32]>, seat: Option<[u8; 32]>) -> io::Result<Self> {
        let marker = root.join("seat-key.sha256");
        let (edge, seat) = match (edge, seat) {
            (None, None) if !marker.try_exists()? => return Ok(Self::Anonymous),
            (Some(edge), Some(seat)) if edge != seat => (edge, seat),
            _ => {
                return Err(io::Error::other(
                    "configure distinct ARENA_SEASON_EDGE_KEY and ARENA_SEASON_SEAT_KEY",
                ));
            }
        };
        let fingerprint = format!("{:x}", Sha256::digest(seat));
        if marker.try_exists()? {
            if fs::read_to_string(marker)? != fingerprint {
                return Err(io::Error::other(
                    "ARENA_SEASON_SEAT_KEY does not match this schedule",
                ));
            }
        } else {
            let mut file = File::create_new(marker)?;
            file.write_all(fingerprint.as_bytes())?;
            file.sync_all()?;
            #[cfg(unix)]
            File::open(root)?.sync_all()?;
        }
        Ok(Self::Edge { edge, seat })
    }

    pub fn issue(&self, season: &str, headers: &HeaderMap, now: u64) -> Result<String, Error> {
        let Self::Edge { edge, seat } = self else {
            // A misrouted proxy request must not silently consume an anonymous seat.
            if [ACCOUNT, TIMESTAMP, SIGNATURE]
                .iter()
                .any(|&h| headers.contains_key(h))
            {
                return Err(unauthorized());
            }
            return Ok(Uuid::new_v4().to_string());
        };
        let account = one(headers, ACCOUNT)?;
        let timestamp = one(headers, TIMESTAMP)?;
        let signature = decode(one(headers, SIGNATURE)?).ok_or_else(unauthorized)?;
        if !(1..=128).contains(&account.len())
            || !account
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-_.:@".contains(&c))
            || !season
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-')
            || !timestamp.bytes().all(|c| c.is_ascii_digit())
            || timestamp.starts_with('0')
            || now.abs_diff(timestamp.parse().map_err(|_| unauthorized())?) > MAX_SKEW
        {
            return Err(unauthorized());
        }
        let mut mac = Hmac::<Sha256>::new_from_slice(edge).unwrap();
        mac.update(
            format!(
                "arena-season-join-v1\nPOST\n/api/seasons/{season}/join\n{timestamp}\n{account}"
            )
            .as_bytes(),
        );
        mac.verify_slice(&signature).map_err(|_| unauthorized())?;

        // Neither the proxy key nor a time-dependent signature is a seat token.
        // The same subject can recover it on another device or after restart.
        let mut credential = Hmac::<Sha256>::new_from_slice(seat).unwrap();
        credential.update(format!("arena-season-seat-v1\n{season}\n{account}").as_bytes());
        Ok(B64.encode(credential.finalize().into_bytes()))
    }
}
