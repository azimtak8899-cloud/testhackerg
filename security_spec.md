# Firestore Security Specification

This specification outlines the data invariants, threat model (Dirty Dozen Payloads), and test validation plan for the Voxify AI Firestore deployment.

## 1. Data Invariants

1. **Ownership Constraint**: Users can only create, view, or delete their own `audiotracks` documents. The `userId` property must strictly match the authenticated user's standard `request.auth.uid`.
2. **Immutability Invariant**: The `userId` and `timestamp` fields are immutable once generated. They cannot be modified during updates. (Since we only support creation and deletion, updates are disabled by default for `AudioTrack` documents, except if specifically permitted for system actions, but here we do not support update at all. This completely prevents any "status hijacking" or "shadow updates").
3. **Maturity Limit**: Any track generated must have a valid non-empty `text`, a supported `voice` character, a non-empty `audio` base64 string, and a valid timestamp matching standard server timestamping.
4. **ID Format Constraint**: The document ID must be a valid ID matching `^[a-zA-Z0-9_\-]+$`.

---

## 2. The "Dirty Dozen" Threat Payloads

Below are twelve malicious payloads designed to crack the Firestore security gates.

### Payload 1: Identity Spoofing (Unauthenticated Create)
- **Path**: `audiotracks/track_123`
- **Action**: Create
- **Auth**: None (Unauthenticated)
- **Payload**:
  ```json
  {
    "id": "track_123",
    "userId": "victim_uid",
    "text": "Hello world",
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": 1718698183000
  }
  ```
- **Expectation**: `PERMISSION_DENIED`

### Payload 2: UID Spoofing (Different User ID in Payload)
- **Path**: `audiotracks/track_123`
- **Action**: Create
- **Auth**: `request.auth.uid = "attacker_uid"`
- **Payload**:
  ```json
  {
    "id": "track_123",
    "userId": "victim_uid",
    "text": "Hello world",
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": 1718698183000
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (Payload `userId` "victim_uid" does not match auth UID "attacker_uid").

### Payload 3: Spoofing Admin Status (Attempt to alter role or gain access with unverified email)
- **Path**: `audiotracks/track_123`
- **Action**: Create
- **Auth**: `request.auth.uid = "attacker_uid"`, but setting email to admin and `email_verified = false`.
- **Payload**:
  ```json
  {
    "id": "track_123",
    "userId": "attacker_uid",
    "text": "Hello world",
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": 1718698183000
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (Email must be verified).

### Payload 4: Type Injection (Injecting integer where string is required)
- **Path**: `audiotracks/track_123`
- **Action**: Create
- **Auth**: `request.auth.uid = "victim_uid"`, query as `victim_uid` with verified email.
- **Payload**:
  ```json
  {
    "id": "track_123",
    "userId": "victim_uid",
    "text": 12345,
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": 1718698183000
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (Field `text` must be a string).

### Payload 5: Large Payload Attack (Denial of Wallet payload size injection)
- **Path**: `audiotracks/track_123`
- **Action**: Create
- **Auth**: `request.auth.uid = "victim_uid"`, email verified.
- **Payload**:
  ```json
  {
    "id": "track_123",
    "userId": "victim_uid",
    "text": "Hello".repeat(5000), 
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": 1718698183000
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (Size of text exceeds limit of 5000 characters).

### Payload 6: ID Poisoning (Junk symbols in Document ID)
- **Path**: `audiotracks/track#!@`
- **Action**: Create
- **Auth**: `request.auth.uid = "victim_uid"`, email verified.
- **Payload**:
  ```json
  {
    "id": "track#!@",
    "userId": "victim_uid",
    "text": "Hello",
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": 1718698183000
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (Document ID does not match correct characters regex).

### Payload 7: Client Timestamp Injection (Not using Server Timestamp)
- **Path**: `audiotracks/track_123`
- **Action**: Create
- **Auth**: `request.auth.uid = "victim_uid"`, email verified.
- **Payload**:
  ```json
  {
    "id": "track_123",
    "userId": "victim_uid",
    "text": "Hello world",
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": 9999999999999
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (Must bind timestamp to request.time / server timestamp).

### Payload 8: Blanket Read Attempt by unauthorized user
- **Path**: `audiotracks/track_123` (owned by `victim_uid`)
- **Action**: Get
- **Auth**: `request.auth.uid = "attacker_uid"`, email verified.
- **Expectation**: `PERMISSION_DENIED` (Attacker cannot read victim's track document).

### Payload 9: Blanket Collection Query (Query without filter)
- **Path**: `audiotracks` (list query)
- **Action**: List
- **Auth**: `request.auth.uid = "attacker_uid"`, email verified.
- **Expectation**: `PERMISSION_DENIED` (Rule blocks blanket non-owner read queries).

### Payload 10: Unauthorized Delete Attack
- **Path**: `audiotracks/track_123` (owned by `victim_uid`)
- **Action**: Delete
- **Auth**: `request.auth.uid = "attacker_uid"`, email verified.
- **Expectation**: `PERMISSION_DENIED` (Only original owner can delete).

### Payload 11: Ghost Field Injection (Shadow Update)
- **Path**: `audiotracks/track_123`
- **Action**: Create
- **Auth**: `request.auth.uid = "victim_uid"`, email verified.
- **Payload**:
  ```json
  {
    "id": "track_123",
    "userId": "victim_uid",
    "text": "Hello world",
    "voice": "Kore",
    "emotion": "neutral",
    "audio": "aGVsbG8=",
    "mimeType": "audio/wav",
    "timestamp": "request.time",
    "isPremiumAccount": true
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (Contains extra unapproved schema keys, rejected by keys size/matching validation).

### Payload 12: Direct Updates Attempt (Immutable collection)
- **Path**: `audiotracks/track_123`
- **Action**: Update
- **Auth**: `request.auth.uid = "victim_uid"`, email verified.
- **Payload**:
  ```json
  {
    "text": "Altered script"
  }
  ```
- **Expectation**: `PERMISSION_DENIED` (We do not allow client-initiated updates to generated audiotracks in this model).
