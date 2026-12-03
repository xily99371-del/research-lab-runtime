// Execute only these maintained reference solutions with the public tests included in learner downloads.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,parse} from 'node:path';
import test from 'node:test';
import {TRAINING_CHAPTERS} from '../src/guided/training-catalog.js';
import {projectDownload} from '../src/guided/project-download.js';

const solutions = {
  'camera-buffer': {
    filename:'camera_buffer.cpp',
    code:`#include <cstddef>
#include <deque>
#include <vector>

std::vector<long long> simulate_camera(const std::vector<long long>& arrival_ms,
                                       int capacity, long long service_ms) {
    // Contains the completion time of every accepted frame still in the system.
    std::deque<long long> finishes;
    std::vector<long long> waits;
    waits.reserve(arrival_ms.size());
    const std::size_t total_slots = static_cast<std::size_t>(capacity) + 1;
    for (const long long arrival : arrival_ms) {
        while (!finishes.empty() && finishes.front() <= arrival) {
            finishes.pop_front();
        }
        if (finishes.size() == total_slots) {
            waits.push_back(-1);
            continue;
        }
        const long long start = finishes.empty() ? arrival : finishes.back();
        waits.push_back(start - arrival);
        finishes.push_back(start + service_ms);
    }
    return waits;
}`
  },
  'visual-place-retrieval': {
    filename:'retrieval.py',
    code:`from math import hypot

def rank_places(query, gallery, k):
    query_norm = hypot(*query)
    def sort_key(entry):
        place, vector = entry
        dot = sum(x * y for x, y in zip(query, vector))
        return (-dot / (query_norm * hypot(*vector)), place)

    return [place for place, _ in sorted(gallery, key=sort_key)[:k]]

def recall_at_k(rankings, positives, k):
    hits = sum(bool(set(ranked[:k]) & correct) for ranked, correct in zip(rankings, positives))
    return hits / len(rankings)`
  },
  'dynamic-array': {
    filename:'dynamic_array.cpp',
    code:`#include <utility>

std::pair<long long, long long> growth(long long initial, long long count) {
    long long capacity = initial;
    long long copies = 0;
    while (capacity < count) {
        copies += capacity;
        capacity *= 2;
    }
    return {capacity, copies};
}`
  },
  'grid-shortest-path': {
    filename:'grid_bfs.cpp',
    code:`#include <queue>
#include <string>
#include <utility>
#include <vector>

int shortest_steps(const std::vector<std::string>& grid) {
    const int rows = grid.size();
    const int cols = grid.front().size();
    if (grid[0][0] == '#' || grid.back().back() == '#') return -1;
    std::vector<std::vector<int>> distance(rows, std::vector<int>(cols, -1));
    std::queue<std::pair<int, int>> pending;
    distance[0][0] = 0;
    pending.push({0, 0});
    const int deltas[4][2] = {{0, 1}, {1, 0}, {-1, 0}, {0, -1}};
    while (!pending.empty()) {
        const auto [row, col] = pending.front();
        pending.pop();
        if (row == rows - 1 && col == cols - 1) return distance[row][col];
        for (const auto& delta : deltas) {
            const int r = row + delta[0];
            const int c = col + delta[1];
            if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
            if (grid[r][c] == '#' || distance[r][c] >= 0) continue;
            distance[r][c] = distance[row][col] + 1;
            pending.push({r, c});
        }
    }
    return -1;
}`
  },
  'pointcloud-arc': {
    filename:'fit_arc.py',
    code:`from math import hypot
from statistics import mean, median

def fit_radii(points, center):
    cx, cy = center
    distances = [hypot(x - cx, y - cy) for x, y in points]
    return mean(distances), median(distances)`
  },
  'temporal-gradient': {
    filename:'temporal_gradient.py',
    code:`def loss_grad(w, xs, ys):
    errors = [w * x - y for x, y in zip(xs, ys)]
    loss = sum(error * error for error in errors) / (2 * len(xs))
    gradient = sum(error * x for error, x in zip(errors, xs)) / len(xs)
    return loss, gradient

def split_windows(intervals, cutoff):
    training = [i for i, (_, end) in enumerate(intervals) if end < cutoff]
    validation = [i for i, (start, _) in enumerate(intervals) if start >= cutoff]
    return training, validation`
  },
  'ros-time-frame': {
    filename:'align_pose.py',
    code:`from math import sin, cos, radians

def map_point(before, after, t, point):
    t0, x0, y0, yaw0 = before
    t1, x1, y1, yaw1 = after
    if not t0 <= t <= t1:
        raise ValueError("outside pose interval")
    alpha = (t - t0) / (t1 - t0)
    tx = x0 + alpha * (x1 - x0)
    ty = y0 + alpha * (y1 - y0)
    shortest_turn = (yaw1 - yaw0 + 180) % 360 - 180
    yaw = radians(yaw0 + alpha * shortest_turn)
    px, py = point
    return tx + cos(yaw) * px - sin(yaw) * py, ty + sin(yaw) * px + cos(yaw) * py`
  }
};

test('every downloadable training unit has a native execution fixture',()=>{
  assert.deepEqual(TRAINING_CHAPTERS.map(chapter=>chapter.id).sort(),Object.keys(solutions).sort());
});

for (const chapter of TRAINING_CHAPTERS) {
  test('run the downloaded project for '+chapter.id,async t=>{
    const solution = solutions[chapter.id];
    assert.equal(chapter.filename,solution.filename);
    const cwd = await mkdtemp(join(tmpdir(),'research-lab-project-'));
    t.after(()=>rm(cwd,{recursive:true,force:true}));
    await writeFile(join(cwd,chapter.filename),projectDownload(chapter,solution.code),'utf8');
    const options = {cwd,encoding:'utf8',timeout:30_000,stdio:['ignore','pipe','pipe']};
    let output;
    if (chapter.language==='cpp') {
      const binary = parse(chapter.filename).name;
      assert.equal(chapter.coding.command,`c++ -std=c++17 -O2 ${chapter.filename} -o ${binary} && ./${binary}`);
      execFileSync('c++',['-std=c++17','-O2','-UNDEBUG',chapter.filename,'-o',binary],options);
      output = execFileSync(join(cwd,binary),[],options);
    } else {
      assert.equal(chapter.language,'python');
      assert.equal(chapter.coding.command,'python3 '+chapter.filename);
      output = execFileSync('python3',['-I',chapter.filename],options);
    }
    assert.equal(output.trim(),chapter.coding.expected);
  });
}
