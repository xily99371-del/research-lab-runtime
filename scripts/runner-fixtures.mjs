// Fixed code for release regression and signed grading acceptance.
export const twoSum = `def solve(data):
    seen = {}
    for index, value in enumerate(data["nums"]):
        complement = data["target"] - value
        if complement in seen:
            return [seen[complement], index]
        seen[value] = index
    return []`;

export const binarySearch = `json solve(const json& data) {
    const auto& nums = data.at("nums");
    const int target = data.at("target").get<int>();
    int left = 0, right = static_cast<int>(nums.size());
    while (left < right) {
        const int mid = left + (right - left) / 2;
        if (nums.at(mid).get<int>() < target) left = mid + 1;
        else right = mid;
    }
    return left < static_cast<int>(nums.size()) && nums.at(left).get<int>() == target ? left : -1;
}`;

// These reference nodes implement the four public build_node() contracts.
export const topicNode = `from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, HistoryPolicy, QoSProfile, ReliabilityPolicy
from std_msgs.msg import String


def build_node():
    node = Node("uppercase_reference")
    qos = QoSProfile(
        history=HistoryPolicy.KEEP_LAST, depth=10,
        reliability=ReliabilityPolicy.RELIABLE,
        durability=DurabilityPolicy.VOLATILE,
    )
    publisher = node.create_publisher(String, "/training/output", qos)

    def on_message(message):
        output = String()
        output.data = message.data.upper()
        publisher.publish(output)

    node.input_subscription = node.create_subscription(String, "/training/input", on_message, qos)
    return node`;

export const serviceNode = `from example_interfaces.srv import AddTwoInts
from rclpy.node import Node


def build_node():
    node = Node("add_reference")

    def add(request, response):
        response.sum = request.a + request.b
        return response

    node.add_service = node.create_service(AddTwoInts, "/training/add", add)
    return node`;

export const tfNode = `import math

from geometry_msgs.msg import TransformStamped
from rclpy.node import Node
from tf2_ros.static_transform_broadcaster import StaticTransformBroadcaster


def build_node():
    node = Node("static_tf_reference")
    node.broadcaster = StaticTransformBroadcaster(node)
    transform = TransformStamped()
    transform.header.stamp = node.get_clock().now().to_msg()
    transform.header.frame_id = "world"
    transform.child_frame_id = "sensor"
    transform.transform.translation.x = 1.0
    transform.transform.translation.y = 2.0
    transform.transform.translation.z = 0.0
    transform.transform.rotation.z = math.sin(math.pi / 4)
    transform.transform.rotation.w = math.cos(math.pi / 4)
    node.broadcaster.sendTransform(transform)
    return node`;

export const actionNode = `from example_interfaces.action import Fibonacci
from rclpy.action import ActionServer
from rclpy.node import Node


def build_node():
    node = Node("fibonacci_reference")

    def execute(goal_handle):
        values = []
        a, b = 0, 1
        for _ in range(goal_handle.request.order):
            values.append(a)
            a, b = b, a + b
        result = Fibonacci.Result()
        result.sequence = values
        goal_handle.succeed()
        return result

    node.fibonacci_server = ActionServer(node, Fibonacci, "/training/fibonacci", execute)
    return node`;

export const wrongTwoSum = `def solve(data):
    return []`;
