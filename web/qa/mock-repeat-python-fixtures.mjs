// Fixed reference solutions for native execution of the two Python transfer papers.
export const PYTHON_REPEAT_SOLUTIONS = {
  'windows-dl-v1': {
    filename:'replay_mean.py',
    code:`def replay_mean(rows, validation_start):
    import heapq

    pending = []
    confirmed_sum = 0
    confirmed_count = 0
    predictions = []
    absolute_error = 0.0
    scored_count = 0

    for issued, released, target in rows:
        while pending and pending[0][0] <= issued:
            _, confirmed = heapq.heappop(pending)
            confirmed_sum += confirmed
            confirmed_count += 1

        if issued >= validation_start:
            if confirmed_count:
                prediction = confirmed_sum / confirmed_count
                predictions.append(prediction)
                absolute_error += abs(prediction - target)
                scored_count += 1
            else:
                predictions.append(None)

        heapq.heappush(pending, (released, target))

    mae = absolute_error / scored_count if scored_count else None
    return predictions, mae`
  },
  'frames-fit-v1': {
    filename:'segment_offsets.py',
    code:`def segment_offsets(map_points, pose, length):
    tx, ty, yaw = pose
    cosine, sine = math.cos(yaw), math.sin(yaw)
    offsets = []
    for x, y in map_points:
        dx, dy = x - tx, y - ty
        local_x = cosine * dx + sine * dy
        local_y = -sine * dx + cosine * dy
        s = min(length, max(0.0, local_x))
        offsets.append((s, math.hypot(local_x - s, local_y)))
    return offsets`
  }
};
