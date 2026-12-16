import type { Lesson } from "./lessons";

export const models: Lesson[] = [
  {
    id: "regression",
    title: "Predict a rover’s range",
    goal: "Train a linear model, plot its loss and test a prediction it has never seen.",
    steps: [
      "Run the data cell. Each pair gives a battery fraction and the distance a rover travelled in metres. Reserve the test examples for the final check.",
      "Run the training cell and inspect the loss curve. Change the learning rate to 0.02 and train again. How quickly does loss fall?",
      "Run the test cell. Compare predicted distances to the measured values. Try another battery fraction and explain the mean absolute error.",
    ],
    starter: {
      board: "notebook",
      components: [],
      code: `# %% Training and test data
train = [(0.1, 6), (0.3, 14), (0.5, 21), (0.7, 31), (0.9, 39)]
test = [(0.2, 10), (0.6, 26), (0.8, 35)]
print("Training samples", len(train))
print("Held out for testing", len(test))
# %% Fit a line with gradient descent
rate = 0.3
weight, bias = 0.0, 0.0
loss = []

def predict(x):
    return weight * x + bias

for epoch in range(80):
    errors = [predict(x) - y for x, y in train]
    n = len(train)
    loss.append(sum(e * e for e in errors) / n)
    weight -= rate * 2 * sum(e * x for e, (x, y) in zip(errors, train)) / n
    bias -= rate * 2 * sum(errors) / n

print("Final training loss", round(loss[-1], 3))
plot(loss)
# %% Measure error on unseen data
errors = []
for x, actual in test:
    estimate = predict(x)
    print("Prediction", round(estimate, 1), "Actual", actual)
    errors.append(abs(estimate - actual))
print("Mean absolute error (m)", round(sum(errors) / len(test), 2))
# %% Try a new input
charge = 0.45
print("Estimated range (m)", round(predict(charge), 1))`,
    },
  },
  {
    id: "classifier",
    title: "Teach a robot to sort",
    goal: "Train a nearest-neighbour classifier and test it with unseen sensor readings.",
    steps: [
      "Run the first cell. Sort the samples by their light reading and predict the class at 55.",
      "Run the classifier. Compare one neighbour with three. What happens near the boundary?",
      "Test the model, then add a mislabeled sample to the training set. Run all cells again and compare accuracy.",
    ],
    starter: {
      board: "notebook",
      components: [],
      code: `# %% Labeled light readings
train = [(12, "dark"), (23, "dark"), (38, "dark"),
         (57, "bright"), (78, "bright"), (94, "bright")]
test = [(17, "dark"), (45, "dark"), (54, "bright"), (88, "bright")]
print(train)
# %% Build the classifier
k = 3
def classify(value):
    distances = sorted((abs(value - x), label) for x, label in train)
    votes = [label for d, label in distances[:k]]
    return max(votes, key=votes.count)
print("At 55", classify(55))
# %% Evaluate on the test set
correct = 0
for value, label in test:
    guess = classify(value)
    print(value, guess, "expected", label)
    if label == guess:
        correct += 1
print("Accuracy (%)", 100 * correct / len(test))
# %% Test a new object
print(classify(52))`,
    },
  },
  {
    id: "notebook",
    title: "Blank model notebook",
    goal: "Start a Python experiment with your own data and share the notebook.",
    steps: [
      "Add your examples in the first cell or import a small CSV. Use a separate set for testing.",
      "Add a code cell to train your model. Use plot(values) to inspect a numeric series.",
      "Add a test cell and a text cell. Explain your evaluation metric and one case where your model struggles.",
    ],
    starter: {
      board: "notebook",
      components: [],
      code: `# %% Explore the data
samples = [4, 8, 11, 18, 23]
print("Mean", sum(samples) / len(samples))
plot(samples)
# %% Train
# Build your model here
# %% Test
# Try an unseen example`,
    },
  },
];
