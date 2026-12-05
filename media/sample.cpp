#include <vector>
#include <string>
#include "widget.h"

namespace app {
template <typename T> class Stack {
public:
  void push(const T& value) { items.push_back(value); }
  bool empty() const { return items.empty(); }
private:
  std::vector<T> items;
};

enum class Color { Red, Green, Blue };

int compute(int a, int b, const std::string &name, std::vector<int> *values, bool verbose = false) {
  if (a > b) return a - b;
  for (int i = 0; i < a; ++i) {
    switch (i) {
    case 0: values->push_back(i); break;
    default: break;
    }
  }
  auto sum = [&](int x) { return x + a + b; };
  int arr[] = {1, 2, 3, 4};
  while (verbose && !name.empty()) { verbose = false; }
  return sum(arr[0]) * 2;
}
} // namespace app
