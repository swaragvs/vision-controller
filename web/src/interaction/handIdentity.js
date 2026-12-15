function validWrist(hand) {
  const wrist = hand.landmarks && hand.landmarks[0];
  return wrist
    && Number.isFinite(wrist.x)
    && Number.isFinite(wrist.y);
}

export function associateHandIds(
  detections,
  previousHands,
  nextHandId,
  maxWristDistance
) {
  if (!Array.isArray(detections) || !Array.isArray(previousHands)) {
    throw new TypeError('Hand identity matching requires hand arrays.');
  }
  if (!Number.isFinite(maxWristDistance) || maxWristDistance <= 0) {
    throw new RangeError('Maximum wrist matching distance must be positive.');
  }

  const pairs = [];
  detections.forEach((detection, detectionIndex) => {
    if (!validWrist(detection)) return;
    previousHands.forEach((previous, previousIndex) => {
      if (
        !validWrist(previous)
        || detection.handedness?.categoryName
          !== previous.handedness?.categoryName
      ) {
        return;
      }
      const distance = Math.hypot(
        detection.landmarks[0].x - previous.landmarks[0].x,
        detection.landmarks[0].y - previous.landmarks[0].y
      );
      if (distance <= maxWristDistance) {
        pairs.push({ detectionIndex, previousIndex, distance });
      }
    });
  });
  pairs.sort((first, second) => (
    first.distance - second.distance
    || first.detectionIndex - second.detectionIndex
    || first.previousIndex - second.previousIndex
  ));

  const assignedDetection = new Set();
  const assignedPrevious = new Set();
  const hands = detections.map((detection) => ({
    ...detection,
    handId: null
  }));
  for (const pair of pairs) {
    if (
      assignedDetection.has(pair.detectionIndex)
      || assignedPrevious.has(pair.previousIndex)
    ) {
      continue;
    }
    hands[pair.detectionIndex].handId = previousHands[pair.previousIndex].handId;
    assignedDetection.add(pair.detectionIndex);
    assignedPrevious.add(pair.previousIndex);
  }

  let assignedNextHandId = nextHandId;
  for (const hand of hands) {
    if (hand.handId === null) hand.handId = assignedNextHandId++;
  }

  return {
    hands,
    nextHandId: assignedNextHandId
  };
}

export function retainRecentHandTracks(
  previousHands,
  currentHands,
  timestamp,
  retentionMs
) {
  if (!Number.isFinite(timestamp) || !Number.isFinite(retentionMs) || retentionMs < 0) {
    throw new RangeError('Hand identity retention requires valid timing values.');
  }

  const currentIds = new Set(currentHands.map((hand) => hand.handId));
  const activeHands = currentHands.map((hand) => ({
    ...hand,
    lastSeen: timestamp
  }));
  const temporarilyMissing = previousHands.filter((hand) => (
    !currentIds.has(hand.handId)
    && Number.isFinite(hand.lastSeen)
    && timestamp >= hand.lastSeen
    && timestamp - hand.lastSeen <= retentionMs
  ));
  return [...activeHands, ...temporarilyMissing];
}
