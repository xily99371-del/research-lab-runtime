// Compile and run the learner download for each form using these fixed reference implementations.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {CPP_REPEAT_SOLUTIONS} from './mock-repeat-cpp-fixtures.mjs';
import {PYTHON_REPEAT_SOLUTIONS} from './mock-repeat-python-fixtures.mjs';
import {MOCK_FORMS, resolveMockPaper, mockDownload} from '../src/guided/mock-exams.js';

const referenceSolutions = {
  'camera-deadline-v1': {
    filename: 'latest_frame.cpp',
    code: `std::vector<int> latest_frame(
    const std::vector<std::pair<long long,long long>>& results,
    const std::vector<long long>& ticks, long long max_age) {
  std::vector<int> output;
  int best = -1;
  std::size_t next = 0;
  for (long long tick : ticks) {
    while (next < results.size() && results[next].second <= tick) {
      if (best < 0 || results[next].first > results[best].first) {
        best = static_cast<int>(next);
      }
      ++next;
    }
    output.push_back(best >= 0 && tick - results[best].first <= max_age ? best : -1);
  }
  return output;
}`
  },
  'search-vpr-v1': {
    filename: 'nearest.cpp',
    code: `std::vector<int> nearest(int n, const std::vector<std::pair<int,int>>& edges,
                         const std::vector<int>& starts) {
  std::vector<std::vector<int>> neighbors(n);
  for (const auto& [a, b] : edges) {
    neighbors[a].push_back(b);
    neighbors[b].push_back(a);
  }

  std::vector<int> distance(n, -1);
  std::queue<int> frontier;
  for (int start : starts) {
    if (distance[start] == -1) {
      distance[start] = 0;
      frontier.push(start);
    }
  }
  while (!frontier.empty()) {
    const int vertex = frontier.front();
    frontier.pop();
    for (int neighbor : neighbors[vertex]) {
      if (distance[neighbor] == -1) {
        distance[neighbor] = distance[vertex] + 1;
        frontier.push(neighbor);
      }
    }
  }
  return distance;
}`
  },
  'windows-dl-v1': {
    filename: 'forecast.py',
    code: `def forecast(values, width):
    if len(values) <= width:
        return []
    window_sum = sum(values[:width])
    predictions = []
    for t in range(width, len(values)):
        predictions.append(window_sum / width)
        window_sum += values[t] - values[t - width]
    return predictions`
  },
  'frames-fit-v1': {
    filename: 'map_residual.py',
    code: `def residuals(points, pose, line):
    tx, ty, yaw = pose
    a, b, c = line
    normal_length = math.hypot(a, b)
    cosine, sine = math.cos(yaw), math.sin(yaw)
    distances = []
    for x, y in points:
        map_x = tx + cosine * x - sine * y
        map_y = ty + sine * x + cosine * y
        distances.append((a * map_x + b * map_y + c) / normal_length)
    return distances`
  }
};

const versions = [
  {paperVersion:'original-v1',solutions:referenceSolutions},
  {paperVersion:'transfer-v1',solutions:{...CPP_REPEAT_SOLUTIONS,...PYTHON_REPEAT_SOLUTIONS}}
];

for (const {paperVersion,solutions} of versions) {
  test('every released family has a '+paperVersion+' compilation fixture', () => {
    assert.deepEqual(MOCK_FORMS.map(form => form.id).sort(),Object.keys(solutions).sort());
  });

  for (const [formId, solution] of Object.entries(solutions)) {
    test('downloaded public tests pass for '+formId+' '+paperVersion, async t => {
      const paper = resolveMockPaper({formId,paperVersion});
      assert.equal(paper?.filename,solution.filename);
      const cwd = await mkdtemp(join(tmpdir(),'research-lab-mock-'));
      t.after(() => rm(cwd,{recursive:true,force:true}));
      await writeFile(join(cwd,solution.filename),mockDownload(paper,solution.code),'utf8');
      const options = {cwd,encoding:'utf8',timeout:30_000,stdio:['ignore','pipe','pipe']};
      let output;
      if (solution.filename.endsWith('.cpp')) {
        execFileSync('c++',['-std=c++17','-O2','-Wall','-Wextra','-pedantic','-UNDEBUG',
          solution.filename,'-o','exam'],options);
        output = execFileSync(join(cwd,'exam'),[],options);
      } else {
        output = execFileSync('python3',['-I',solution.filename],options);
      }
      assert.equal(output.trim(),'OK');
    });
  }
}
