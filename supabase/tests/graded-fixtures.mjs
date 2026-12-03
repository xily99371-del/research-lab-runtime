import {twoSum, wrongTwoSum, binarySearch, topicNode, serviceNode, actionNode, tfNode}
  from '../../scripts/runner-fixtures.mjs';

const rotate = `import math


def solve(data):
    q = data["q"]
    norm = math.sqrt(sum(t * t for t in q))
    if norm == 0:
        return None
    x, y, z, w = [t / norm for t in q]
    a, b, c = data["v"]
    tx, ty, tz = 2 * (y*c - z*b), 2 * (z*a - x*c), 2 * (x*b - y*a)
    return [a + w*tx + y*tz - z*ty, b + w*ty + z*tx - x*tz, c + w*tz + x*ty - y*tx]`;

export const gradedFixtures = [
  {id:'python', task_id:'two_sum', language:'python', code:twoSum},
  {id:'wrong', task_id:'two_sum', language:'python', code:wrongTwoSum},
  {id:'cpp', task_id:'binary_search', language:'cpp', code:binarySearch},
  {id:'rotation', task_id:'quaternion_rotate', language:'python', code:rotate},
  {id:'topic', task_id:'ros_topic', language:'ros2_python', code:topicNode},
  {id:'service', task_id:'ros_service', language:'ros2_python', code:serviceNode},
  {id:'action', task_id:'ros_action', language:'ros2_python', code:actionNode},
  {id:'tf', task_id:'ros_tf', language:'ros2_python', code:tfNode}
];
